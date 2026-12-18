param([ValidateSet('commercial','free')][string]$Edition='commercial')
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$stage=Join-Path $root 'release\FrotaServer'
$archive=Join-Path $root 'release\ArtiSys-Frota-Server.zip'
if(Test-Path $stage){Remove-Item $stage -Recurse -Force}
New-Item -ItemType Directory -Force $stage | Out-Null
foreach($part in @('runtime','src','shared','migrations','seeds','branding','persistence','electron','dist','tooling','package.json','package-lock.json')){
 Copy-Item (Join-Path $root $part) $stage -Recurse -Force
}
Copy-Item (Join-Path $PSScriptRoot 'install-backend-service.ps1') $stage
Copy-Item (Join-Path $PSScriptRoot 'update-managed.ps1') $stage
Copy-Item (Join-Path $root 'docs\TRACKING.md') $stage
Copy-Item (Join-Path $root 'docs\USO.txt') $stage
$node=(Get-Command node.exe -ErrorAction Stop).Source
Copy-Item $node (Join-Path $stage 'node.exe')
$nodeVersion=(& $node -p 'process.version').Trim()
$license=Join-Path (Split-Path $node) 'LICENSE'
if(Test-Path $license){Copy-Item $license (Join-Path $stage 'LICENSE-Node.txt')}
else{Invoke-WebRequest -UseBasicParsing "https://raw.githubusercontent.com/nodejs/node/$nodeVersion/LICENSE" -OutFile (Join-Path $stage 'LICENSE-Node.txt')}
$winsw=Join-Path $stage 'FrotaServer.exe'
Invoke-WebRequest -UseBasicParsing 'https://github.com/winsw/winsw/releases/download/v2.14.2/WinSW-x64.exe' -OutFile $winsw
if((Get-FileHash -Algorithm SHA256 $winsw).Hash.ToLowerInvariant() -ne '77bc980a0ad882ada588d7682ad4281fcdf4a540e6dd599e35d3a28d1f622448'){throw 'Checksum WinSW invalido.'}
Invoke-WebRequest -UseBasicParsing 'https://raw.githubusercontent.com/winsw/winsw/v2.14.2/LICENSE.txt' -OutFile (Join-Path $stage 'LICENSE-WinSW.txt')
Push-Location $stage
try{
 npm ci --omit=dev --ignore-scripts --no-audit --no-fund
 if($LASTEXITCODE -ne 0){throw 'Dependencias do servidor invalidas.'}
 & $node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json'));p.frotaEdition=process.argv[1];fs.writeFileSync('package.json',JSON.stringify(p,null,2));" $Edition
 if($LASTEXITCODE -ne 0){throw 'Falha ao marcar a edicao.'}
 & (Join-Path $stage 'node.exe') --check runtime/service.mjs
 if($LASTEXITCODE -ne 0){throw 'Runtime do servidor invalido.'}
}finally{Pop-Location}
if(Test-Path $archive){Remove-Item $archive -Force}
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $archive -CompressionLevel Optimal
Write-Host "Servidor opcional empacotado: $archive"
