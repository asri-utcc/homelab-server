$ErrorActionPreference = "Stop"

$cacheDir = $env:LAB_CACHE_DIR
$inDir = $env:LAB_IN_DIR
$outDir = $env:LAB_OUT_DIR
$workDir = $env:LAB_WORK_DIR

$sdkDir = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$jbrDir = "C:\Program Files\Android\Android Studio\jbr"

$env:ANDROID_HOME = $sdkDir
$env:ANDROID_SDK_ROOT = $sdkDir
$env:JAVA_HOME = $jbrDir
$env:PATH = "$jbrDir\bin;$sdkDir\platform-tools;$env:PATH"

Write-Host "LAB_PROGRESS 10 Preparing Gradle 8.11.1 on worker..."

# Reuse already-installed Gradle 8.11.1 from user wrapper cache if available, else download into LAB_CACHE_DIR
$gradleBat = $null
$userDistRoot = Join-Path $env:USERPROFILE ".gradle\wrapper\dists\gradle-8.11.1-all"
if (Test-Path $userDistRoot) {
    $found = Get-ChildItem -Path $userDistRoot -Filter "gradle.bat" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { $gradleBat = $found.FullName }
}

if (-not $gradleBat) {
    $cachedGradle = Join-Path $cacheDir "gradle-8.11.1\bin\gradle.bat"
    if (-not (Test-Path $cachedGradle)) {
        Write-Host "Downloading Gradle 8.11.1-bin.zip..."
        $gZip = Join-Path $cacheDir "gradle-8.11.1-bin.zip"
        & curl.exe -L --fail --retry 3 -o $gZip "https://services.gradle.org/distributions/gradle-8.11.1-bin.zip"
        if ($LASTEXITCODE -ne 0) { throw "Failed to download Gradle" }
        & tar.exe -xf $gZip -C $cacheDir
        if ($LASTEXITCODE -ne 0) { throw "Failed to extract Gradle" }
        Remove-Item -Force $gZip -ErrorAction SilentlyContinue
    }
    $gradleBat = $cachedGradle
}

Write-Host "Using Gradle: $gradleBat"

Write-Host "LAB_PROGRESS 25 Staging Android project + tsbridge.aar..."
$projDir = Join-Path $workDir "android"
New-Item -ItemType Directory -Force -Path $projDir | Out-Null
Copy-Item -Path (Join-Path $inDir "android\*") -Destination $projDir -Recurse -Force

$libsDir = Join-Path $projDir "app\libs"
New-Item -ItemType Directory -Force -Path $libsDir | Out-Null
Copy-Item -Path (Join-Path $inDir "tsbridge.aar") -Destination (Join-Path $libsDir "tsbridge.aar") -Force

$signingPropsSrc = Join-Path $inDir "signing.properties"
if (Test-Path $signingPropsSrc) {
    Copy-Item -Path $signingPropsSrc -Destination (Join-Path $projDir "signing.properties") -Force
    Get-ChildItem -Path $inDir -Filter "*.jks" | ForEach-Object {
        Copy-Item -Path $_.FullName -Destination (Join-Path $projDir $_.Name) -Force
    }
    Get-ChildItem -Path $inDir -Filter "*.keystore" | ForEach-Object {
        Copy-Item -Path $_.FullName -Destination (Join-Path $projDir $_.Name) -Force
    }
    Write-Host "Signing mode: Shared Homelab keystore"
} else {
    Write-Host "Signing mode: Worker debug keystore (no signing.properties supplied)"
}

$localProps = "sdk.dir=$($sdkDir -replace '\\', '/')"
Set-Content -Path (Join-Path $projDir "local.properties") -Value $localProps -Encoding ASCII

Push-Location $projDir
try {
    Write-Host "LAB_PROGRESS 45 Compiling Homelab Android APK (assembleRelease)..."
    & $gradleBat assembleRelease --no-daemon --stacktrace
    if ($LASTEXITCODE -ne 0) { throw "Gradle assembleRelease failed" }

    $apkSrc = Join-Path $projDir "app\build\outputs\apk\release\app-release.apk"
    if (-not (Test-Path $apkSrc)) {
        throw "Expected APK not found at $apkSrc"
    }
    $verMatch = Select-String -Path (Join-Path $projDir "app\build.gradle.kts") -Pattern 'versionName\s*=\s*"([^"]+)"' | Select-Object -First 1
    $verName = if ($verMatch) { $verMatch.Matches.Groups[1].Value } else { "1.0.2" }
    $apkName = "Homelab-v$verName.apk"
    $apkDst = Join-Path $outDir $apkName
    Copy-Item $apkSrc $apkDst -Force
    $sizeMB = [math]::Round((Get-Item $apkDst).Length / 1MB, 2)
    Write-Host "LAB_PROGRESS 100 Built $apkName ($sizeMB MB)"
} finally {
    Pop-Location
}
