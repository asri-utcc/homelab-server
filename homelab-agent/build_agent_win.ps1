# Offloaded build for homelab-agent.exe (never build on homelab). Installs a portable Go into
# LAB_CACHE_DIR on first use, then vets, tests and builds the agent from %LAB_IN_DIR%\<src>.
#
#   agent-ctl run --name build-homelab-agent --node auto --os windows --cache-key go-agent-v1 \
#     --input <dir with *.go> --input homelab-agent/build_agent_win.ps1 \
#     --cmd-win 'powershell -NoProfile -ExecutionPolicy Bypass -File "%LAB_IN_DIR%\build_agent_win.ps1" -Version 1.5.0' \
#     --out-dir <dir>
param([string]$Version = "", [string]$SrcName = "")

$ErrorActionPreference = "Stop"
$cacheDir = $env:LAB_CACHE_DIR
$inDir = $env:LAB_IN_DIR
$outDir = $env:LAB_OUT_DIR

$goRoot = Join-Path $cacheDir "go"
$goExe = Join-Path $goRoot "bin\go.exe"
if (-not (Test-Path $goExe)) {
    Write-Host "LAB_PROGRESS 10 Downloading portable Go toolchain..."
    $goVer = ((Invoke-WebRequest -Uri "https://go.dev/VERSION?m=text" -UseBasicParsing).Content -split "`n")[0].Trim()
    $goZip = Join-Path $cacheDir "$goVer.windows-amd64.zip"
    & curl.exe -L --fail --retry 3 -o $goZip "https://go.dev/dl/$goVer.windows-amd64.zip"
    if ($LASTEXITCODE -ne 0) { throw "Go download failed" }
    if (Test-Path $goRoot) { Remove-Item -Recurse -Force $goRoot }
    & tar.exe -xf $goZip -C $cacheDir
    if ($LASTEXITCODE -ne 0) { throw "Go extract failed" }
    Remove-Item -Force $goZip -ErrorAction SilentlyContinue
}
$env:GOROOT = $goRoot
$env:GOPATH = Join-Path $cacheDir "gopath"
$env:GOCACHE = Join-Path $cacheDir "gocache"
$env:GOTOOLCHAIN = "local"
$env:PATH = "$goRoot\bin;$env:PATH"

# Source dir: the input folder that contains go.mod.
$src = if ($SrcName) { Join-Path $inDir $SrcName } else { (Get-ChildItem -Path $inDir -Recurse -Filter go.mod | Select-Object -First 1).DirectoryName }
if (-not $src) { throw "go.mod not found under $inDir" }
Set-Location $src
& $goExe version

Write-Host "LAB_PROGRESS 30 go vet"
& $goExe vet ./...
if ($LASTEXITCODE -ne 0) { throw "go vet failed" }

Write-Host "LAB_PROGRESS 50 go test"
& $goExe test -count=1 ./...
if ($LASTEXITCODE -ne 0) { throw "go test failed" }

Write-Host "LAB_PROGRESS 75 go build"
$env:GOOS = "windows"; $env:GOARCH = "amd64"; $env:CGO_ENABLED = "0"
$ld = "-s -w -H windowsgui"
if ($Version) { $ld += " -X main.AgentVersion=$Version" }
& $goExe build -trimpath -ldflags $ld -o (Join-Path $outDir "homelab-agent.exe") .
if ($LASTEXITCODE -ne 0) { throw "go build failed" }
$exe = Get-Item (Join-Path $outDir "homelab-agent.exe")
$hash = (Get-FileHash $exe.FullName -Algorithm SHA256).Hash
Write-Host "BUILT $($exe.Length) bytes sha256=$hash"
Write-Host "LAB_PROGRESS 100 done"
