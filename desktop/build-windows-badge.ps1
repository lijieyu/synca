param([Parameter(Mandatory=$true)][ValidateSet('x64','arm64')][string]$Arch,
      [Parameter(Mandatory=$true)][string]$OutputDirectory,
      [Parameter(Mandatory=$true)][string]$Headers,
      [Parameter(Mandatory=$true)][string]$TestDirectory,
      [switch]$RunTests)
$ErrorActionPreference = 'Stop'
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
$installation = & $vswhere -latest -products '*' -property installationPath
if (!$installation) { throw 'Visual Studio C++ build tools are required.' }
$vcvars = Join-Path $installation 'VC/Auxiliary/Build/vcvarsall.bat'
New-Item -ItemType Directory -Force -Path $OutputDirectory,$TestDirectory | Out-Null
$target = if ($Arch -eq 'arm64') { 'amd64_arm64' } else { 'amd64' }
$source = Join-Path $PSScriptRoot 'native/windows-taskbar-badge.cpp'
$binary = Join-Path $OutputDirectory 'synca-taskbar-badge.node'
$object = Join-Path $TestDirectory 'badge.obj'
$import = Join-Path $TestDirectory 'badge.lib'
$command = 'call "'+$vcvars+'" '+$target+' >nul && cl.exe /nologo /O2 /MT /W4 /WX /EHsc /std:c++17 /D_WIN32_WINNT=0x0A00 /DNAPI_VERSION=8 /I"'+$Headers+'" /LD "'+$source+'" /Fo:"'+$object+'" /link /OUT:"'+$binary+'" /IMPLIB:"'+$import+'" user32.lib gdi32.lib gdiplus.lib ole32.lib uuid.lib'
& $env:ComSpec /d /s /c $command
if ($LASTEXITCODE -ne 0) { throw "Windows badge addon build failed: $LASTEXITCODE" }
$source = Join-Path $PSScriptRoot 'native/windows-badge-renderer.test.cpp'
$test = Join-Path $TestDirectory 'badge-renderer-test.exe'
$command = 'call "'+$vcvars+'" '+$target+' >nul && cl.exe /nologo /O2 /MT /W4 /WX /EHsc /std:c++17 /D_WIN32_WINNT=0x0A00 "'+$source+'" /Fe:"'+$test+'" /Fo:"'+$object+'" /link user32.lib gdi32.lib gdiplus.lib'
& $env:ComSpec /d /s /c $command
if ($LASTEXITCODE -ne 0) { throw "Windows badge renderer test build failed: $LASTEXITCODE" }
if ($RunTests) {
    & $test $TestDirectory
    if ($LASTEXITCODE -ne 0) { throw "Windows badge renderer test failed: $LASTEXITCODE" }
}
Remove-Item -LiteralPath $object -Force
