param([ValidateSet('install','start','stop','status','uninstall')][string]$Action='status',[string]$DataDir,[switch]$Lan)
$ErrorActionPreference='Stop'
$name='ArtiSysFrotaServer'
$target=Join-Path $env:ProgramFiles 'ArtiSys Frota Server'
function RequireAdmin {
 $p=[Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
 if(!$p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Execute como administrador.'}
}
function Esc($x){[Security.SecurityElement]::Escape([string]$x)}
function CheckExit {if($LASTEXITCODE -ne 0){throw "Falha no SCM: $LASTEXITCODE"}}
function StopSafe {
 $s=Get-Service $name -ErrorAction SilentlyContinue
 if($s -and $s.Status -ne 'Stopped'){Stop-Service $name -ErrorAction Stop;$s.WaitForStatus('Stopped',[TimeSpan]::FromSeconds(60))}
}
if($Action -eq 'status'){Get-Service $name -ErrorAction SilentlyContinue;exit}
RequireAdmin
if($Action -eq 'start'){Start-Service $name;exit}
if($Action -eq 'stop'){StopSafe;exit}
if(!$DataDir){throw 'Informe -DataDir com a pasta data do Frota.'}
$DataDir=[IO.Path]::GetFullPath($DataDir)
$marker=Join-Path $DataDir 'service-managed.json'
$endpoint=Join-Path $DataDir 'service-endpoint.json'
if($Action -eq 'uninstall'){
 if(!(Test-Path $marker)){throw 'Marcador ausente. Confira a pasta da instalacao.'}
 $registered=Get-Content $marker -Raw|ConvertFrom-Json
 if($registered.service -ne $name -or $registered.dataDir -ne $DataDir){throw 'Marcador de outro servico.'}
 StopSafe
 if(Get-Service $name -ErrorAction SilentlyContinue){& sc.exe delete $name|Out-Null;CheckExit}
 Remove-Item -LiteralPath $endpoint,$marker -Force -ErrorAction SilentlyContinue
 Write-Host 'Servico removido. Banco e backups preservados. Arquivos do programa em Program Files foram mantidos.'
 exit
}
if(Get-Service $name -ErrorAction SilentlyContinue){throw 'Servico ja registrado. Desinstale antes de atualizar o pacote.'}
if(Test-Path $marker){throw 'Marcador de servico existente. Verifique a instalacao anterior.'}
if(!(Test-Path (Join-Path $DataDir 'artisys-frota-manutencao.sqlite'))){throw 'Inicialize a conta administrativa no desktop primeiro.'}
if(Test-Path $endpoint){throw 'Servidor ja configurado. Encerre-o antes da instalacao.'}
foreach($part in @('node.exe','FrotaServer.exe','runtime\service.mjs','dist\index.html','package.json','node_modules')){
 if(!(Test-Path (Join-Path $PSScriptRoot $part))){throw "Pacote incompleto: $part"}
}
Write-Host 'Feche o Frota completamente (inclusive bandeja) antes de prosseguir. Use a mesma conta Windows que ativou o Frota e configurou o GPS.'
$credential=Get-Credential -Message 'Conta Windows proprietaria do banco (necessaria para DPAPI; senha armazenada pelo Windows SCM)'
if(!$credential){throw 'Cancelado.'}
$version=(Get-Content (Join-Path $PSScriptRoot 'package.json') -Raw|ConvertFrom-Json).version
if(Test-Path $target){throw 'Pasta do programa ja existe. Renomeie-a apos verificar a instalacao anterior; nao sobrescrevemos silenciosamente.'}
$created=$false
try{
 New-Item -ItemType Directory $target|Out-Null
 Copy-Item (Join-Path $PSScriptRoot '*') $target -Recurse -Force
 # The service may read its code, never modify it; secrets remain in the original per-user data directory.
 $logs=Join-Path $DataDir 'service-logs'
 New-Item -ItemType Directory -Force $logs|Out-Null
 $args='runtime/service.mjs --managed'
 if($Lan){$args+=' --lan'}
 $xml="<service><id>$name</id><name>ArtiSys Frota Server</name><description>Backend permanente da frota</description><executable>$(Esc (Join-Path $target 'node.exe'))</executable><arguments>$(Esc $args)</arguments><workingdirectory>$(Esc $target)</workingdirectory><env name='FROTA_DATA_DIR' value='$(Esc $DataDir)'/><logpath>$(Esc $logs)</logpath><log mode='roll'/><stoptimeout>30sec</stoptimeout><startmode>Automatic</startmode><delayedAutoStart>true</delayedAutoStart><onfailure action='restart' delay='10 sec'/></service>"
 [IO.File]::WriteAllText((Join-Path $target 'FrotaServer.xml'),$xml)
 @{service=$name;dataDir=$DataDir;version=$version}|ConvertTo-Json -Compress|Set-Content -LiteralPath $marker -Encoding UTF8
 New-Service -Name $name -BinaryPathName ('"'+(Join-Path $target 'FrotaServer.exe')+'"') -DisplayName 'ArtiSys Frota Server' -Credential $credential -StartupType Automatic|Out-Null
 $created=$true
 & sc.exe config $name 'start=' 'delayed-auto'|Out-Null;CheckExit
 & sc.exe failure $name 'reset=' '86400' 'actions=' 'restart/10000/restart/30000/restart/60000'|Out-Null;CheckExit
 Start-Service $name
 (Get-Service $name).WaitForStatus('Running',[TimeSpan]::FromSeconds(45))
 $ready=$false
 for($i=0;$i -lt 60;$i++){if(Test-Path $endpoint){$ready=$true;break};Start-Sleep -Seconds 1}
 if(!$ready){throw 'Backend nao publicou canal local. Verifique logs, permissao Log on as a service e a conta Windows.'}
 Write-Host 'Servico instalado. Abra o desktop da mesma versao; ele conectara ao servidor.'
}catch{
 if($created){try{StopSafe;& sc.exe delete $name|Out-Null;CheckExit}catch{throw 'Falha de instalacao e de reversao do servico. Verifique o SCM antes de abrir o Frota.'}}
 Remove-Item -LiteralPath $endpoint,$marker -Force -ErrorAction SilentlyContinue
 throw
}
