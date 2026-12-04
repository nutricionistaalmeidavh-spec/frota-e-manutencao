function Sha256([string]$Path) { $h=[Security.Cryptography.SHA256]::Create();$s=[IO.File]::OpenRead([IO.Path]::GetFullPath($Path));try{return ([BitConverter]::ToString($h.ComputeHash($s))).Replace('-','').ToLowerInvariant()}finally{$s.Dispose();$h.Dispose()} }
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Join-Path $PSScriptRoot '..\vendor\tracking'
New-Item -ItemType Directory -Force $root | Out-Null
function Fetch([string]$Name,[string]$Url,[string]$Hash) {
 if ($Hash -notmatch '^[0-9a-fA-F]{64}$') { throw "Invalid checksum for $Name" }
 $dest=Join-Path $root $Name
 if ((Test-Path $dest) -and ((Sha256 $dest) -eq $Hash)) {return}
 $tmp="$dest.download"
 try { Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $tmp
 if ((Sha256 $tmp) -ne $Hash) {throw "Checksum mismatch: $Name"}
 Move-Item $tmp $dest -Force
 } finally {Remove-Item $tmp -Force -ErrorAction SilentlyContinue}
}
Fetch 'traccar.zip' 'https://github.com/traccar/traccar/releases/download/v6.18.1/traccar-other-6.18.1.zip' 'bfd6f627791c44a2395379e1e0f3c2d1bc192d58ac17f23c00a897b7349bee4a'
Fetch 'java.zip' 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_windows_hotspot_21.0.13.1_2.zip' 'e15ee1e54a5a3b38027a09cedfa87bc3348d7dd3ce50866dd3d9671d7fffc6c1'
Fetch 'winsw.exe' 'https://github.com/winsw/winsw/releases/download/v2.14.2/WinSW-x64.exe' '77bc980a0ad882ada588d7682ad4281fcdf4a540e6dd599e35d3a28d1f622448'
Fetch 'cloudflared.exe' 'https://github.com/cloudflare/cloudflared/releases/download/2026.11.1/cloudflared-windows-amd64.exe' '341deda3db5ec498a0482254d6c38c0b7cf01a30c37bb5dd95d2216d08955e35'
$pg='https://get.enterprisedb.com/postgresql/postgresql-17.12-3-windows-x64-binaries.zip'
$checksum=(Invoke-WebRequest -UseBasicParsing -Uri "$pg.sha256").Content
if($checksum -is [byte[]]){$checksum=[Text.Encoding]::UTF8.GetString($checksum)}
$match=[regex]::Match([string]$checksum,'(?i)\b[0-9a-f]{64}\b')
if (!$match.Success) {throw 'Official PostgreSQL checksum unavailable'}
Fetch 'postgres.zip' $pg $match.Value
Copy-Item (Join-Path $PSScriptRoot 'tracking-service.ps1') $root -Force
Copy-Item (Join-Path $PSScriptRoot '..\docs\TRACKING.md') $root -Force
$notices=Join-Path $root 'licenses'
New-Item -ItemType Directory -Force $notices | Out-Null
# Retain all licenses and notices included in the upstream archives.
$licenses=@{
 'traccar-Apache-2.0.txt'='https://raw.githubusercontent.com/traccar/traccar/v6.18.1/LICENSE.txt'
 'winsw-MIT.txt'='https://raw.githubusercontent.com/winsw/winsw/v2.14.2/LICENSE.txt'
 'cloudflared-Apache-2.0.txt'='https://raw.githubusercontent.com/cloudflare/cloudflared/2026.11.1/LICENSE'
 'postgresql.txt'='https://raw.githubusercontent.com/postgres/postgres/REL_17_12/COPYRIGHT'
}
foreach ($name in $licenses.Keys) {Write-Host "License: $name"; Invoke-WebRequest -UseBasicParsing -Uri $licenses[$name] -OutFile (Join-Path $notices $name)}
Get-ChildItem $root -File | Where-Object {$_.Name -ne 'SHA256SUMS.txt'} | ForEach-Object {"$(Sha256 $_.FullName)  $($_.Name)"} | Set-Content (Join-Path $root 'SHA256SUMS.txt') -Encoding ASCII
