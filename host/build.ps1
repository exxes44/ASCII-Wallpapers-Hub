$ErrorActionPreference = 'Stop'

$hostDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$srcDir  = Join-Path $hostDir 'src'
$libDir  = Join-Path $hostDir 'lib'
$binDir  = Join-Path $hostDir 'bin'
$outExe  = Join-Path $binDir 'AsciiEyeWallpaper.exe'

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
    throw "C# compiler not found at $csc (.NET Framework 4.x required)."
}

$coreDll = Join-Path $libDir 'Microsoft.Web.WebView2.Core.dll'
$wfDll   = Join-Path $libDir 'Microsoft.Web.WebView2.WinForms.dll'
$loader  = Join-Path $libDir 'WebView2Loader.dll'

if (-not ((Test-Path $coreDll) -and (Test-Path $wfDll) -and (Test-Path $loader))) {
    Write-Host "WebView2 libraries missing in $libDir; downloading from NuGet..."
    New-Item -ItemType Directory -Force -Path $libDir | Out-Null
    $r = Invoke-WebRequest -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/index.json" -UseBasicParsing
    $ver = (($r.Content | ConvertFrom-Json).versions | Where-Object { $_ -notmatch 'prerelease' }) | Select-Object -Last 1
    $nupkg = Join-Path $env:TEMP "webview2.$ver.zip"
    $tmp = Join-Path $env:TEMP "webview2_$ver"
    Invoke-WebRequest -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$ver/microsoft.web.webview2.$ver.nupkg" -OutFile $nupkg -UseBasicParsing
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
    Expand-Archive -Path $nupkg -DestinationPath $tmp -Force
    $netLib = Get-ChildItem (Join-Path $tmp 'lib') | Where-Object { $_.Name -match '^net4' } | Select-Object -First 1
    Copy-Item (Join-Path $netLib.FullName 'Microsoft.Web.WebView2.Core.dll') $libDir -Force
    Copy-Item (Join-Path $netLib.FullName 'Microsoft.Web.WebView2.WinForms.dll') $libDir -Force
    Copy-Item (Join-Path $tmp 'runtimes\win-x64\native\WebView2Loader.dll') $libDir -Force
    Remove-Item $tmp, $nupkg -Recurse -Force
}

New-Item -ItemType Directory -Force -Path $binDir | Out-Null
Copy-Item $coreDll, $wfDll, $loader $binDir -Force

$sources = Get-ChildItem $srcDir -Filter '*.cs' | ForEach-Object { $_.FullName }
$manifest = Join-Path $srcDir 'app.manifest'

$argsList = @(
    '/nologo',
    '/target:winexe',
    '/platform:x64',
    '/optimize+',
    "/out:$outExe",
    "/win32manifest:$manifest",
    '/reference:System.dll',
    '/reference:System.Core.dll',
    '/reference:System.Drawing.dll',
    '/reference:System.Windows.Forms.dll',
    '/reference:System.Web.Extensions.dll',
    "/reference:$coreDll",
    "/reference:$wfDll"
) + $sources

Write-Host "Compiling AsciiEyeWallpaper.exe..."
& $csc @argsList
if ($LASTEXITCODE -ne 0) {
    throw "csc.exe failed with exit code $LASTEXITCODE"
}

Write-Host "Build succeeded: $outExe"
Get-Item $outExe | Select-Object FullName, Length, LastWriteTime
