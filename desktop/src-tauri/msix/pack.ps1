<#
Puts a built Wasl into an MSIX package for the Microsoft Store.

  pwsh pack.ps1 -Exe target\release\desktop.exe -Version 1.0.0 `
    -IdentityName 12345Name.Wasl -Publisher "CN=…" -PublisherDisplayName "…"

The three identity values are on Partner Center's "Product identity" page and must
match it exactly. The package is not signed: the Store signs it after certification.
Needs the Windows SDK (makeappx and makepri).
#>
param(
  [Parameter(Mandatory)] [string] $Exe,
  [Parameter(Mandatory)] [string] $Version,
  [Parameter(Mandatory)] [string] $IdentityName,
  [Parameter(Mandatory)] [string] $Publisher,
  [Parameter(Mandatory)] [string] $PublisherDisplayName,
  # Must be a name reserved in Partner Center.
  [string] $DisplayName = 'Wasl',
  [string] $OutDir = '.'
)
$ErrorActionPreference = 'Stop'

# The Store keeps the fourth number for itself and refuses a first number of 0.
if ($Version -notmatch '^[1-9]\d*\.\d+\.\d+$') {
  throw "The Microsoft Store needs a version like 1.0.0 that does not start with 0; got '$Version'."
}

function Find-SdkTool([string] $name) {
  $tool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\$name" |
    Sort-Object { [version] $_.Directory.Parent.Name } | Select-Object -Last 1
  if (-not $tool) { throw "$name not found: install the Windows SDK." }
  $tool.FullName
}
function Invoke-Tool([string] $tool) {
  $output = & $tool @args
  if ($LASTEXITCODE) { $output | Out-Host; throw "$(Split-Path $tool -Leaf) failed ($LASTEXITCODE)." }
}
$makeappx = Find-SdkTool makeappx.exe
$makepri = Find-SdkTool makepri.exe

$work = Join-Path ([IO.Path]::GetTempPath()) "wasl-msix-$([guid]::NewGuid())"
$stage = Join-Path $work 'package'
try {
  New-Item -ItemType Directory $stage | Out-Null
  Copy-Item $Exe "$stage\Wasl.exe"
  Copy-Item "$PSScriptRoot\Assets" $stage -Recurse

  $manifest = Get-Content "$PSScriptRoot\AppxManifest.xml" -Raw -Encoding utf8
  $values = @{
    IdentityName = $IdentityName; Publisher = $Publisher; Version = "$Version.0"
    DisplayName = $DisplayName; PublisherDisplayName = $PublisherDisplayName
  }
  foreach ($key in $values.Keys) {
    $manifest = $manifest.Replace("{{$key}}", [Security.SecurityElement]::Escape($values[$key]))
  }
  [IO.File]::WriteAllText("$stage\AppxManifest.xml", $manifest)

  # The index that lets Windows pick a logo by scale and size.
  $config = "$work\priconfig.xml"
  Invoke-Tool $makepri createconfig /cf $config /dq lang-ar /pv 10.0.0 /o
  # Otherwise the scale-200 logos go to a second index meant for a bundle.
  $xml = [xml](Get-Content $config -Raw)
  $packaging = $xml.SelectSingleNode('/resources/packaging')
  if ($packaging) { [void] $packaging.ParentNode.RemoveChild($packaging) }
  $xml.Save($config)
  Invoke-Tool $makepri new /pr $stage /cf $config /mn "$stage\AppxManifest.xml" /of "$stage\resources.pri" /o

  New-Item -ItemType Directory $OutDir -Force | Out-Null
  $package = Join-Path (Resolve-Path $OutDir) "Wasl-${Version}_x64.msix"
  Invoke-Tool $makeappx pack /d $stage /p $package /h SHA256 /o
  $package
} finally {
  Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
