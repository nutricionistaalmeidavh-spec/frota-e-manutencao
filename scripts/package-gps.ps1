$ErrorActionPreference='Stop'
& "$PSScriptRoot\prepare-tracking.ps1"
$root=Join-Path $PSScriptRoot '..'
New-Item -ItemType Directory -Force (Join-Path $root 'release') | Out-Null
Compress-Archive -Path (Join-Path $root 'vendor\tracking') -DestinationPath (Join-Path $root 'release\ArtiSys-GPS.zip') -CompressionLevel NoCompression -Force
