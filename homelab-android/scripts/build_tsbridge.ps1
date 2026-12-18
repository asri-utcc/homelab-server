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

$goRoot = Join-Path $cacheDir "go"
$goPath = Join-Path $cacheDir "gopath"
$goCache = Join-Path $cacheDir "gocache"
$ndkParent = Join-Path $cacheDir "ndk"
$ndkDir = Join-Path $ndkParent "android-ndk-r27c"

# 1. Install portable Go into LAB_CACHE_DIR if missing
$goExe = Join-Path $goRoot "bin\go.exe"
if (-not (Test-Path $goExe)) {
    Write-Host "LAB_PROGRESS 10 Downloading portable Go toolchain..."
    $verText = (Invoke-WebRequest -Uri "https://go.dev/VERSION?m=text" -UseBasicParsing).Content
    $goVer = ($verText -split "`n")[0].Trim()
    Write-Host "Latest Go version: $goVer"
    $goZip = Join-Path $cacheDir "$goVer.windows-amd64.zip"
    $goUrl = "https://go.dev/dl/$goVer.windows-amd64.zip"
    if (-not (Test-Path $goZip)) {
        & curl.exe -L --fail --retry 3 -o $goZip $goUrl
        if ($LASTEXITCODE -ne 0) { throw "Failed to download Go from $goUrl" }
    }
    Write-Host "LAB_PROGRESS 20 Extracting Go..."
    if (Test-Path $goRoot) { Remove-Item -Recurse -Force $goRoot }
    & tar.exe -xf $goZip -C $cacheDir
    if ($LASTEXITCODE -ne 0) { throw "Failed to extract Go zip" }
    Remove-Item -Force $goZip -ErrorAction SilentlyContinue
}

# 2. Install Android NDK r27c into LAB_CACHE_DIR if missing
if (-not (Test-Path (Join-Path $ndkDir "toolchains"))) {
    Write-Host "LAB_PROGRESS 30 Downloading Android NDK r27c..."
    New-Item -ItemType Directory -Force -Path $ndkParent | Out-Null
    $ndkZip = Join-Path $ndkParent "android-ndk-r27c-windows.zip"
    $ndkUrl = "https://dl.google.com/android/repository/android-ndk-r27c-windows.zip"
    if (-not (Test-Path $ndkZip)) {
        & curl.exe -L --fail --retry 3 -o $ndkZip $ndkUrl
        if ($LASTEXITCODE -ne 0) { throw "Failed to download Android NDK" }
    }
    Write-Host "LAB_PROGRESS 45 Extracting Android NDK r27c..."
    & tar.exe -xf $ndkZip -C $ndkParent
    if ($LASTEXITCODE -ne 0) { throw "Failed to extract NDK zip" }
    Remove-Item -Force $ndkZip -ErrorAction SilentlyContinue
}

$env:GOROOT = $goRoot
$env:GOPATH = $goPath
$env:GOCACHE = $goCache
$env:ANDROID_NDK_HOME = $ndkDir
$env:PATH = "$goRoot\bin;$goPath\bin;$jbrDir\bin;$sdkDir\platform-tools;$env:PATH"

New-Item -ItemType Directory -Force -Path $goPath, $goCache | Out-Null

Write-Host "Go version: $(& $goExe version)"
Write-Host "NDK: $ndkDir"

# 3. Install gomobile & gobind if missing
$gomobileExe = Join-Path $goPath "bin\gomobile.exe"
$gobindExe = Join-Path $goPath "bin\gobind.exe"
if (-not (Test-Path $gomobileExe) -or -not (Test-Path $gobindExe)) {
    Write-Host "LAB_PROGRESS 55 Installing gomobile & gobind..."
    & $goExe install golang.org/x/mobile/cmd/gomobile@latest
    if ($LASTEXITCODE -ne 0) { throw "go install gomobile failed" }
    & $goExe install golang.org/x/mobile/cmd/gobind@latest
    if ($LASTEXITCODE -ne 0) { throw "go install gobind failed" }
    & $gomobileExe init
    if ($LASTEXITCODE -ne 0) { throw "gomobile init failed" }
}

# 4. Prepare tsbridge source in workDir
Write-Host "LAB_PROGRESS 65 Fetching Tailscale tsnet dependencies..."
$srcDir = Join-Path $workDir "tsbridge"
New-Item -ItemType Directory -Force -Path $srcDir | Out-Null
Copy-Item -Path (Join-Path $inDir "tsbridge\*") -Destination $srcDir -Recurse -Force

Push-Location $srcDir
try {
    & $goExe get tailscale.com/tsnet@latest
    if ($LASTEXITCODE -ne 0) { throw "go get tailscale.com/tsnet failed" }
    & $goExe get -tool golang.org/x/mobile/cmd/gobind@latest
    if ($LASTEXITCODE -ne 0) { throw "go get -tool gobind failed" }
    & $goExe mod tidy
    if ($LASTEXITCODE -ne 0) { throw "go mod tidy failed" }
    & $goExe get golang.org/x/mobile/bind@latest
    if ($LASTEXITCODE -ne 0) { throw "go get mobile/bind failed" }

    Write-Host "LAB_PROGRESS 80 Compiling tsbridge.aar (arm64 + amd64, API 26)..."
    $aarOut = Join-Path $outDir "tsbridge.aar"
    & $gomobileExe bind -v "-target=android/arm64,android/amd64" "-androidapi=26" "-ldflags=-s -w" -o $aarOut .
    if ($LASTEXITCODE -ne 0) { throw "gomobile bind failed" }

    # Copy resolved go.mod / go.sum back to outDir so repo stays reproducible
    Copy-Item "go.mod" (Join-Path $outDir "go.mod") -Force
    if (Test-Path "go.sum") { Copy-Item "go.sum" (Join-Path $outDir "go.sum") -Force }
} finally {
    Pop-Location
}

$aarSizeMB = [math]::Round((Get-Item (Join-Path $outDir "tsbridge.aar")).Length / 1MB, 2)
Write-Host "LAB_PROGRESS 100 Built tsbridge.aar ($aarSizeMB MB)"
