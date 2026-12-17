param([ValidateSet('install','start','stop','tunnel','tunnel-stop','backup','restore','retention','hardware','phones','renew')][string]$Action='install',[int]$RetentionDays=0,[switch]$ConfirmRetention,[string]$RestoreFile='',[switch]$ConfirmRestore)
function Sha256([string]$Path) { $h=[Security.Cryptography.SHA256]::Create();$s=[IO.File]::OpenRead([IO.Path]::GetFullPath($Path));try{return ([BitConverter]::ToString($h.ComputeHash($s))).Replace('-','').ToLowerInvariant()}finally{$s.Dispose();$h.Dispose()} }
$ErrorActionPreference='Stop'
$principal=[Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {throw 'Execute como administrador.'}
$bin=Join-Path $env:ProgramFiles 'ArtiSys Tracking'
$data=Join-Path $env:ProgramData 'ArtiSys Tracking'
$pgData=Join-Path $data 'postgres'
$pgService='ArtiSysTrackingPostgres'
$service='ArtiSysTracking'
$tunnelService='ArtiSysTrackingTunnel'
function Run($exe,[string[]]$arguments) {
 & $exe @arguments
 if ($LASTEXITCODE -ne 0) {throw "Falha em $([IO.Path]::GetFileName($exe)): $LASTEXITCODE"}
}
function RandomSecret { $b=New-Object byte[] 32; $rng=[Security.Cryptography.RandomNumberGenerator]::Create(); try{$rng.GetBytes($b)}finally{$rng.Dispose()}; return ([BitConverter]::ToString($b)).Replace('-','').ToLowerInvariant() }
function LockDir($path) {
 New-Item -ItemType Directory -Force $path | Out-Null
 & icacls.exe $path /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-19:(OI)(CI)M' | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Falha ao proteger diretorio de telemetria.'}
}
function ExpandOnce($zip,$dest,$required) {
 if (Test-Path (Join-Path $dest $required)) {return}
 if(Test-Path $dest){throw "Instalacao incompleta em $dest. Verifique antes de repetir."}
 $stage="$dest.stage"
 if(Test-Path $stage){throw "Diretorio temporario existente: $stage"}
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $PSScriptRoot $zip),$stage)
 $file=Get-ChildItem $stage -Recurse -File | Where-Object {$_.FullName.EndsWith("\$required",[StringComparison]::OrdinalIgnoreCase)} | Select-Object -First 1
 if(!$file){throw "Arquivo esperado ausente em $zip : $required"}
 $base=$file.FullName.Substring(0,$file.FullName.Length-$required.Length).TrimEnd('\')
 Move-Item $base $dest
 if(Test-Path $stage){Remove-Item $stage -Recurse -Force}
}
function XmlEscape($v) {return [Security.SecurityElement]::Escape([string]$v)}
function ServiceXml($id,$exe,$arguments,$working) {
 $ex=XmlEscape $exe;$ar=XmlEscape $arguments;$wd=XmlEscape $working;$logs=XmlEscape (Join-Path $data 'logs')
 return "<service><id>$id</id><name>$id</name><description>ArtiSys - $id</description><executable>$ex</executable><arguments>$ar</arguments><workingdirectory>$wd</workingdirectory><startmode>Automatic</startmode><delayedAutoStart>true</delayedAutoStart><onfailure action='restart' delay='10 sec'/><logpath>$logs</logpath><log mode='roll'/><serviceaccount><username>NT AUTHORITY\LocalService</username></serviceaccount></service>"
}
function StopIfRunning($name) { $s=Get-Service $name -ErrorAction SilentlyContinue;if($s -and $s.Status -ne 'Stopped'){Stop-Service $name -Force -ErrorAction Stop;$s.WaitForStatus('Stopped',[TimeSpan]::FromSeconds(40))} }
function StartIfStopped($name) { $s=Get-Service $name -ErrorAction Stop;if($s.Status -ne 'Running'){Start-Service $name;$s.WaitForStatus('Running',[TimeSpan]::FromSeconds(40))} }
function StartTracking {StartIfStopped $pgService;StartIfStopped $service}
$api='http://127.0.0.1:8082/api'
$adminFile=Join-Path $data 'api-admin.xml'
function WaitApi {
 for($i=0;$i -lt 70;$i++){
  try{
   $null=Invoke-RestMethod "$api/server" -TimeoutSec 2 -MaximumRedirection 0
   return
  }catch{Start-Sleep 1}
 }
 throw 'API GPS indisponivel'
}
function LoginGps($credential){
 $body=@{email=$credential.UserName;password=$credential.GetNetworkCredential().Password}
 $null=Invoke-RestMethod "$api/session" -Method Post -Body $body -SessionVariable session -MaximumRedirection 0
 return $session
}
function ProvisionGps {
 WaitApi
 $password=RandomSecret
 $email='admin-'+(RandomSecret)+'@localhost.invalid'
 $admin=New-Object System.Management.Automation.PSCredential($email,(ConvertTo-SecureString $password -AsPlainText -Force))
 $admin | Export-Clixml -Path $adminFile
 $body=@{email=$email;name='ArtiSys local';password=$password}|ConvertTo-Json
 $user=Invoke-RestMethod "$api/users" -Method Post -ContentType 'application/json' -Body $body -MaximumRedirection 0
 if(!$user.administrator){throw 'A primeira conta nao recebeu administracao.'}
 $session=LoginGps $admin
 $server=Invoke-RestMethod "$api/server" -WebSession $session
 $server.registration=$false
 $server.limitCommands=$true
 $null=Invoke-RestMethod "$api/server" -WebSession $session -Method Put -ContentType 'application/json' -Body ($server|ConvertTo-Json -Depth 12)
 $password=RandomSecret
 $email='fleet-'+(RandomSecret)+'@localhost.invalid'
 $body=@{email=$email;name='Frota';password=$password;limitCommands=$true;administrator=$false;deviceLimit=-1}|ConvertTo-Json
 $account=Invoke-RestMethod "$api/users" -WebSession $session -Method Post -ContentType 'application/json' -Body $body
 if($account.administrator -or !$account.limitCommands){throw 'Permissoes GPS incorretas'}
 $credential=New-Object System.Management.Automation.PSCredential($email,(ConvertTo-SecureString $password -AsPlainText -Force))
 $credential | Export-Clixml -Path (Join-Path $data 'api-fleet.xml')
 RenewToken
}
function ProvisionBackupRole {
 $secret=RandomSecret
 $env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $data 'pg-admin.secret'))
 try{
  $sql=('DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=''artisys_backup'') THEN CREATE ROLE artisys_backup LOGIN; END IF; END $$; ALTER ROLE artisys_backup PASSWORD ''{0}''; GRANT pg_read_all_data TO artisys_backup;' -f $secret)
  $sql | & (Join-Path $bin 'postgres\bin\psql.exe') -h 127.0.0.1 -p 55432 -U artisys_pg_admin -d postgres -v ON_ERROR_STOP=1 | Out-Null
  if($LASTEXITCODE -ne 0){throw 'Falha ao criar credencial de backup somente leitura.'}
  $safe=ConvertFrom-SecureString (ConvertTo-SecureString $secret -AsPlainText -Force)
  [IO.File]::WriteAllText((Join-Path $env:LOCALAPPDATA 'ArtiSys-GPS-backup.dpapi'),$safe)
 }finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
}
function RenewToken {
 WaitApi
 $credential=Import-Clixml (Join-Path $data 'api-fleet.xml')
 $session=LoginGps $credential
 $token=Invoke-RestMethod "$api/session/token" -WebSession $session -Method Post -Body @{expiration=[DateTime]::UtcNow.AddYears(1).ToString('yyyy-MM-ddTHH:mm:ssZ')}
 $safe=ConvertFrom-SecureString (ConvertTo-SecureString $token -AsPlainText -Force)
 [IO.File]::WriteAllText((Join-Path $env:LOCALAPPDATA 'ArtiSys-GPS.dpapi'),$safe)
 ProvisionBackupRole
}
function SetProtocols([bool]$hardware){
 StartTracking
 WaitApi
 if(Test-Path $adminFile){$credential=Import-Clixml $adminFile}
 else{$credential=Get-Credential -Message 'Administrador local do Traccar existente'}
 $session=LoginGps $credential
 $rows=@((Invoke-RestMethod "$api/protocols" -WebSession $session) | Where-Object {$_.protocol -in @('gt06','teltonika')})
 if($rows.Count -ne 2){throw 'Protocolos GT06 e Teltonika indisponiveis'}
 $ports=@{gt06=5023;teltonika=5027}
 $transport=if($hardware){'TCP'}else{'DISABLED'}
 try{
  foreach($row in $rows){
   $body=@{port=$ports[$row.protocol];transport=$transport}|ConvertTo-Json
   $null=Invoke-RestMethod "$api/protocols/$($row.id)" -Method Put -WebSession $session -ContentType 'application/json' -Body $body
  }
  for($i=0;$i -lt 15;$i++){
   $listeners=@(Get-NetTCPConnection -State Listen -LocalPort 5023,5027 -ErrorAction SilentlyContinue)
   if($listeners | Where-Object {$_.LocalAddress -notin @('127.0.0.1','::1')}){throw 'Interface inesperada'}
   if($hardware -and ($listeners.LocalPort -contains 5023) -and ($listeners.LocalPort -contains 5027)){return}
   if(!$hardware -and !$listeners.Count){return}
   Start-Sleep 1
  }
  throw 'Falha ao verificar as portas'
 }catch{
  foreach($row in $rows){
   $null=Invoke-RestMethod "$api/protocols/$($row.id)" -Method Put -WebSession $session -ContentType 'application/json' -Body ($row|ConvertTo-Json)
  }
  throw
 }
}
if($Action -eq 'install'){
 if((Get-Service $service -ErrorAction SilentlyContinue) -or (Get-Service $pgService -ErrorAction SilentlyContinue)){throw 'Servicos existentes. Use Iniciar. Nao substituimos dados nem configuracoes automaticamente.'}
 foreach($f in @('traccar.zip','java.zip','winsw.exe','postgres.zip','cloudflared.exe','SHA256SUMS.txt')){if(!(Test-Path (Join-Path $PSScriptRoot $f))){throw "Pacote ausente: $f"}}
 foreach($line in Get-Content (Join-Path $PSScriptRoot 'SHA256SUMS.txt')){
  if($line -match '^([0-9A-Fa-f]{64})  ([A-Za-z0-9_.-]+)$'){
   $expected=$Matches[1];$name=$Matches[2];if((Sha256 (Join-Path $PSScriptRoot $name)) -ne $expected){throw "Pacote alterado: $name"}
  }else{throw 'Manifesto invalido.'}
 }
 if(Get-NetTCPConnection -State Listen -LocalPort 5055,8082,55432 -ErrorAction SilentlyContinue){throw 'Portas locais 5055, 8082 ou 55432 em uso. Nenhum servico existente sera alterado.'}
 if(Test-Path $pgData){throw 'Banco de telemetria existente: nao sera sobrescrito.'}
 New-Item -ItemType Directory -Force $bin | Out-Null
 LockDir $data
 New-Item -ItemType Directory -Force (Join-Path $data 'logs'),(Join-Path $data 'backups') | Out-Null
 Write-Host '[tracking] Expand Traccar archive'
 ExpandOnce 'traccar.zip' (Join-Path $bin 'traccar') 'tracker-server.jar'
 Write-Host '[tracking] Expand Java archive'
 ExpandOnce 'java.zip' (Join-Path $bin 'java') 'bin\java.exe'
 Write-Host '[tracking] Expand PostgreSQL archive'
 ExpandOnce 'postgres.zip' (Join-Path $bin 'postgres') 'bin\postgres.exe'
 Copy-Item (Join-Path $PSScriptRoot 'winsw.exe') (Join-Path $bin 'tracking.exe') -Force
 Copy-Item (Join-Path $PSScriptRoot 'winsw.exe') (Join-Path $bin 'tunnel.exe') -Force
 Copy-Item (Join-Path $PSScriptRoot 'cloudflared.exe') $bin -Force
 $pgBin=Join-Path $bin 'postgres\bin'
 $adminSecret=RandomSecret;$dbSecret=RandomSecret
 $pw=Join-Path $data 'init-pw.txt'
 # initdb drops the Administrators SID on Windows. Temporarily grant the installer user explicitly.
 $installerSid='*'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 & icacls.exe $data /grant:r "${installerSid}:(OI)(CI)M" | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Falha ao autorizar inicializacao do PostgreSQL.'}
 try{
  [IO.File]::WriteAllText($pw,$adminSecret)
  Write-Host '[tracking] Initialize PostgreSQL cluster'
  Run (Join-Path $pgBin 'initdb.exe') @('-D',$pgData,'-U','artisys_pg_admin','--pwfile',$pw,'--auth-host=scram-sha-256','--auth-local=scram-sha-256','--encoding=UTF8','--locale=C')
 }finally{
  Remove-Item $pw -Force -ErrorAction SilentlyContinue
  & icacls.exe $data /remove:g $installerSid /T /C | Out-Null
  if($LASTEXITCODE -ne 0){throw 'Falha ao revogar acesso temporario de inicializacao.'}
 }
 # initdb may set a protected DACL on the cluster; grant the dedicated LocalService SID explicitly.
 & icacls.exe $pgData /grant:r '*S-1-5-19:(OI)(CI)M' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' /T /C | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Falha ao proteger o cluster PostgreSQL.'}
 Add-Content (Join-Path $pgData 'postgresql.conf') @("listen_addresses = '127.0.0.1'","port = 55432","max_connections = 30","shared_buffers = '64MB'") -Encoding ASCII
 Write-Host '[tracking] Register PostgreSQL service'
 Run (Join-Path $pgBin 'pg_ctl.exe') @('register','-N',$pgService,'-D',$pgData,'-S','auto','-U','NT AUTHORITY\LocalService')
 Write-Host '[tracking] Start PostgreSQL service'
 StartIfStopped $pgService
 $env:PGPASSWORD=$adminSecret
 try{
  "CREATE ROLE artisys_tracking LOGIN PASSWORD '$dbSecret';" | & (Join-Path $pgBin 'psql.exe') -h 127.0.0.1 -p 55432 -U artisys_pg_admin -d postgres -v ON_ERROR_STOP=1
  if($LASTEXITCODE -ne 0){throw 'Falha ao criar role.'}
  Run (Join-Path $pgBin 'createdb.exe') @('-h','127.0.0.1','-p','55432','-U','artisys_pg_admin','-O','artisys_tracking','artisys_tracking')
 }finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
 [IO.File]::WriteAllText((Join-Path $data 'pg-admin.secret'),$adminSecret)
 [IO.File]::WriteAllText((Join-Path $data 'pg-app.secret'),$dbSecret)
 $config=Join-Path $data 'traccar.xml'
 $logs=XmlEscape (Join-Path $data 'logs\tracker-server.log')
 $xml=@"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd">
<properties>
<entry key='config.default'>./conf/default.xml</entry>
<entry key='database.driver'>org.postgresql.Driver</entry>
<entry key='database.url'>jdbc:postgresql://127.0.0.1:55432/artisys_tracking</entry>
<entry key='database.user'>artisys_tracking</entry>
<entry key='database.password'>$dbSecret</entry>
<entry key='database.registerUnknown'>false</entry>
<entry key='database.maxPoolSize'>10</entry>
<entry key='database.saveOriginal'>false</entry>
<entry key='protocols.enable'>osmand</entry>
<entry key='gt06.address'>127.0.0.1</entry>
<entry key='gt06.port'>5023</entry>
<entry key='teltonika.address'>127.0.0.1</entry>
<entry key='teltonika.port'>5027</entry>
<entry key='osmand.address'>127.0.0.1</entry>
<entry key='osmand.port'>5055</entry>
<entry key='web.address'>127.0.0.1</entry>
<entry key='web.port'>8082</entry>
<entry key='web.showUnknownDevices'>false</entry>
<entry key='geocoder.enable'>false</entry>
<entry key='geolocation.enable'>false</entry>
<entry key='logger.level'>warning</entry>
<entry key='logger.file'>$logs</entry>
<entry key='filter.enable'>true</entry>
<entry key='filter.duplicate'>true</entry>
<entry key='filter.invalid'>true</entry>
<entry key='report.periodLimit'>2678400</entry>
<entry key='report.maxPositions'>10000</entry>
</properties>
"@
 [IO.File]::WriteAllText($config,$xml,(New-Object Text.UTF8Encoding($false)))
 $tr=Join-Path $bin 'traccar'
 $java=Join-Path $bin 'java\bin\java.exe'
 $jar=Join-Path $tr 'tracker-server.jar'
 $args='-Xms64m -Xmx512m -jar "'+$jar+'" "'+$config+'"'
 $serviceXml=ServiceXml $service $java $args $tr
 $serviceXml=$serviceXml.Replace('</service>',"<depend>$pgService</depend></service>")
 [IO.File]::WriteAllText((Join-Path $bin 'tracking.xml'),$serviceXml)
 Write-Host '[tracking] Register WinSW Traccar service'
 Run (Join-Path $bin 'tracking.exe') @('install')
 Write-Host '[tracking] Start Traccar service'
 StartTracking
 ProvisionGps
 Copy-Item $PSCommandPath (Join-Path $bin 'tracking-service.ps1') -Force
 $job=New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument ('-NoProfile -ExecutionPolicy Bypass -File "'+(Join-Path $bin 'tracking-service.ps1')+'" -Action backup')
 $null=Register-ScheduledTask -TaskName 'ArtiSysTrackingBackup' -Action $job -Trigger (New-ScheduledTaskTrigger -Daily -At 3am) -User SYSTEM -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable) -Force
 Write-Host 'GPS configurado.'
}
elseif($Action -in @('hardware','phones')){
 $config=Join-Path $data 'traccar.xml'
 $original=[IO.File]::ReadAllText($config)
 if($original -notmatch "key='gt06.address'>127\.0\.0\.1<" -or $original -notmatch "key='teltonika.address'>127\.0\.0\.1<"){
  $original=$original.Replace('</properties>',"<entry key='gt06.address'>127.0.0.1</entry><entry key='teltonika.address'>127.0.0.1</entry></properties>")
  StopIfRunning $service
  [IO.File]::WriteAllText($config,$original)
 }
 SetProtocols ($Action -eq 'hardware')
 [IO.File]::WriteAllText((Join-Path $data 'protocol-mode.txt'),$Action)
}
elseif($Action -eq 'start'){Set-Service $pgService -StartupType Automatic;Set-Service $service -StartupType Automatic;StartTracking;$t=Get-Service $tunnelService -ErrorAction SilentlyContinue;if($t -and $t.StartType -ne 'Disabled'){StartIfStopped $tunnelService}}
elseif($Action -eq 'stop'){StopIfRunning $tunnelService;StopIfRunning $service;StopIfRunning $pgService;Set-Service $service -StartupType Manual;Set-Service $pgService -StartupType Manual;$t=Get-Service $tunnelService -ErrorAction SilentlyContinue;if($t -and $t.StartType -ne 'Disabled'){Set-Service $tunnelService -StartupType Manual}}
elseif($Action -eq 'tunnel'){
 if(!(Get-Service $service -ErrorAction SilentlyContinue)){throw 'Instale o rastreamento primeiro.'}
 $secure=Read-Host 'Token do tunel dedicado (rota exclusiva http://127.0.0.1:5055)' -AsSecureString
 $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
 try{$token=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr);if($token -notmatch '^[A-Za-z0-9_+/=.-]{20,8192}$'){throw 'Token invalido.'}
 [IO.File]::WriteAllText((Join-Path $data 'tunnel.secret'),$token)
 }finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr);$token=$null}
 $args='tunnel --no-autoupdate --loglevel error run --token-file "'+(Join-Path $data 'tunnel.secret')+'"'
 $xml=ServiceXml $tunnelService (Join-Path $bin 'cloudflared.exe') $args $bin
 [IO.File]::WriteAllText((Join-Path $bin 'tunnel.xml'),$xml)
 if(!(Get-Service $tunnelService -ErrorAction SilentlyContinue)){Run (Join-Path $bin 'tunnel.exe') @('install')}else{StopIfRunning $tunnelService;Set-Service $tunnelService -StartupType Automatic}
 StartIfStopped $tunnelService
}
elseif($Action -eq 'tunnel-stop'){StopIfRunning $tunnelService;Set-Service $tunnelService -StartupType Disabled}
elseif($Action -eq 'renew'){RenewToken}
elseif($Action -eq 'backup'){
 StartIfStopped $pgService
 $path=Join-Path $data ('backups\tracking-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.dump')
 $env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $data 'pg-app.secret'))
 try{Run (Join-Path $bin 'postgres\bin\pg_dump.exe') @('-h','127.0.0.1','-p','55432','-U','artisys_tracking','-Fc','-f',$path,'artisys_tracking')}finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
 Run (Join-Path $bin 'postgres\bin\pg_restore.exe') @('--list',$path) | Out-Null
 (Sha256 $path) | Set-Content "$path.sha256" -Encoding ASCII
 $external=[Environment]::GetEnvironmentVariable('ARTISYS_FROTA_BACKUP_DIR','Machine')
 if($external){Copy-Item -LiteralPath $path,"$path.sha256" -Destination $external -ErrorAction Stop}
 Write-Host "Backup de telemetria: $path"
}
elseif($Action -eq 'restore'){
 $file=if($RestoreFile){$RestoreFile}else{Read-Host 'Nome do arquivo .dump no diretorio de backups (sem caminho)'}
 if($file -notmatch '^tracking-[0-9]{8}-[0-9]{6}\.dump$'){throw 'Nome invalido.'}
 $path=Join-Path (Join-Path $data 'backups') $file
 if(!(Test-Path $path)){throw 'Backup nao encontrado.'}
 if(!$ConfirmRestore -and (Read-Host 'Digite RESTAURAR para substituir a telemetria atual') -ne 'RESTAURAR'){throw 'Cancelado'}
 if((Test-Path "$path.sha256") -and (Sha256 $path) -ne (Get-Content "$path.sha256")){throw 'Hash de telemetria invalido'}
 $hardware=[bool](Get-NetTCPConnection -State Listen -LocalPort 5023 -ErrorAction SilentlyContinue)
 $mode=Join-Path $data 'protocol-mode.txt'
 if(Test-Path $mode){$hardware=(Get-Content $mode) -eq 'hardware'}
 & $PSCommandPath -Action backup
 StopIfRunning $tunnelService;StopIfRunning $service
 $env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $data 'pg-app.secret'))
 try{Run (Join-Path $bin 'postgres\bin\pg_restore.exe') @('-h','127.0.0.1','-p','55432','-U','artisys_tracking','--clean','--if-exists','--single-transaction','--exit-on-error','-d','artisys_tracking',$path)}finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
 SetProtocols $hardware
}

elseif($Action -eq 'retention'){
 if($RetentionDays -eq 0){
  $raw=Read-Host 'Manter quantos dias de historico GPS (30 a 3650)?'
  if($raw -notmatch '^[0-9]{2,4}$'){throw 'Periodo invalido.'}
  $RetentionDays=[int]$raw
 }
 if($RetentionDays -lt 30 -or $RetentionDays -gt 3650){throw 'Periodo invalido.'}
 if(!$ConfirmRetention){
  Write-Host "Historico anterior a $RetentionDays dias sera removido do banco ativo. OS antigas podem perder o trajeto; backups anteriores podem manter os dados. Ultima posicao de cada dispositivo sera preservada."
  if((Read-Host 'Digite LIMPAR para confirmar') -ne 'LIMPAR'){throw 'Cancelado'}
 }
 $wasRunning=(Get-Service $service -ErrorAction Stop).Status -eq 'Running'
 StopIfRunning $service
 try{
  & $PSCommandPath -Action backup
  $env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $data 'pg-app.secret'))
  try{
   $sql=@"
BEGIN;
SET LOCAL statement_timeout='10min';
DELETE FROM tc_events WHERE eventtime < NOW() - make_interval(days => $RetentionDays);
DELETE FROM tc_positions p WHERE p.fixtime < NOW() - make_interval(days => $RetentionDays)
 AND NOT EXISTS (SELECT 1 FROM tc_devices d WHERE d.positionid=p.id)
 AND NOT EXISTS (SELECT 1 FROM tc_events e WHERE e.positionid=p.id);
COMMIT;
"@
   $sql | & (Join-Path $bin 'postgres\bin\psql.exe') -h 127.0.0.1 -p 55432 -U artisys_tracking -d artisys_tracking -v ON_ERROR_STOP=1
   if($LASTEXITCODE -ne 0){throw 'Falha na retencao: transacao nao concluida.'}
  }finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
  Write-Host 'Retencao aplicada. Backup de seguranca preservado.'
 }finally{if($wasRunning){StartTracking}}
}
,'`
 WaitApi
 $credential=Import-Clixml (Join-Path $data 'api-fleet.xml')
 $session=LoginGps $credential
 $token=Invoke-RestMethod "$api/session/token" -WebSession $session -Method Post -Body @{expiration=[DateTime]::UtcNow.AddYears(1).ToString('yyyy-MM-ddTHH:mm:ssZ')}
 $safe=ConvertFrom-SecureString (ConvertTo-SecureString $token -AsPlainText -Force)
 [IO.File]::WriteAllText((Join-Path $env:LOCALAPPDATA 'ArtiSys-GPS.dpapi'),$safe)
}
function SetProtocols([bool]$hardware){
 StartTracking
 WaitApi
 if(Test-Path $adminFile){$credential=Import-Clixml $adminFile}
 else{$credential=Get-Credential -Message 'Administrador local do Traccar existente'}
 $session=LoginGps $credential
 $rows=@((Invoke-RestMethod "$api/protocols" -WebSession $session) | Where-Object {$_.protocol -in @('gt06','teltonika')})
 if($rows.Count -ne 2){throw 'Protocolos GT06 e Teltonika indisponiveis'}
 $ports=@{gt06=5023;teltonika=5027}
 $transport=if($hardware){'TCP'}else{'DISABLED'}
 try{
  foreach($row in $rows){
   $body=@{port=$ports[$row.protocol];transport=$transport}|ConvertTo-Json
   $null=Invoke-RestMethod "$api/protocols/$($row.id)" -Method Put -WebSession $session -ContentType 'application/json' -Body $body
  }
  for($i=0;$i -lt 15;$i++){
   $listeners=@(Get-NetTCPConnection -State Listen -LocalPort 5023,5027 -ErrorAction SilentlyContinue)
   if($listeners | Where-Object {$_.LocalAddress -notin @('127.0.0.1','::1')}){throw 'Interface inesperada'}
   if($hardware -and ($listeners.LocalPort -contains 5023) -and ($listeners.LocalPort -contains 5027)){return}
   if(!$hardware -and !$listeners.Count){return}
   Start-Sleep 1
  }
  throw 'Falha ao verificar as portas'
 }catch{
  foreach($row in $rows){
   $null=Invoke-RestMethod "$api/protocols/$($row.id)" -Method Put -WebSession $session -ContentType 'application/json' -Body ($row|ConvertTo-Json)
  }
  throw
 }
}
if($Action -eq 'install'){
 if((Get-Service $service -ErrorAction SilentlyContinue) -or (Get-Service $pgService -ErrorAction SilentlyContinue)){throw 'Servicos existentes. Use Iniciar. Nao substituimos dados nem configuracoes automaticamente.'}
 foreach($f in @('traccar.zip','java.zip','winsw.exe','postgres.zip','cloudflared.exe','SHA256SUMS.txt')){if(!(Test-Path (Join-Path $PSScriptRoot $f))){throw "Pacote ausente: $f"}}
 foreach($line in Get-Content (Join-Path $PSScriptRoot 'SHA256SUMS.txt')){
  if($line -match '^([0-9A-Fa-f]{64})  ([A-Za-z0-9_.-]+)$'){
   $expected=$Matches[1];$name=$Matches[2];if((Sha256 (Join-Path $PSScriptRoot $name)) -ne $expected){throw "Pacote alterado: $name"}
  }else{throw 'Manifesto invalido.'}
 }
 if(Get-NetTCPConnection -State Listen -LocalPort 5055,8082,55432 -ErrorAction SilentlyContinue){throw 'Portas locais 5055, 8082 ou 55432 em uso. Nenhum servico existente sera alterado.'}
 if(Test-Path $pgData){throw 'Banco de telemetria existente: nao sera sobrescrito.'}
 New-Item -ItemType Directory -Force $bin | Out-Null
 LockDir $data
 New-Item -ItemType Directory -Force (Join-Path $data 'logs'),(Join-Path $data 'backups') | Out-Null
 Write-Host '[tracking] Expand Traccar archive'
 ExpandOnce 'traccar.zip' (Join-Path $bin 'traccar') 'tracker-server.jar'
 Write-Host '[tracking] Expand Java archive'
 ExpandOnce 'java.zip' (Join-Path $bin 'java') 'bin\java.exe'
 Write-Host '[tracking] Expand PostgreSQL archive'
 ExpandOnce 'postgres.zip' (Join-Path $bin 'postgres') 'bin\postgres.exe'
 Copy-Item (Join-Path $PSScriptRoot 'winsw.exe') (Join-Path $bin 'tracking.exe') -Force
 Copy-Item (Join-Path $PSScriptRoot 'winsw.exe') (Join-Path $bin 'tunnel.exe') -Force
 Copy-Item (Join-Path $PSScriptRoot 'cloudflared.exe') $bin -Force
 $pgBin=Join-Path $bin 'postgres\bin'
 $adminSecret=RandomSecret;$dbSecret=RandomSecret
 $pw=Join-Path $data 'init-pw.txt'
 # initdb drops the Administrators SID on Windows. Temporarily grant the installer user explicitly.
 $installerSid='*'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 & icacls.exe $data /grant:r "${installerSid}:(OI)(CI)M" | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Falha ao autorizar inicializacao do PostgreSQL.'}
 try{
  [IO.File]::WriteAllText($pw,$adminSecret)
  Write-Host '[tracking] Initialize PostgreSQL cluster'
  Run (Join-Path $pgBin 'initdb.exe') @('-D',$pgData,'-U','artisys_pg_admin','--pwfile',$pw,'--auth-host=scram-sha-256','--auth-local=scram-sha-256','--encoding=UTF8','--locale=C')
 }finally{
  Remove-Item $pw -Force -ErrorAction SilentlyContinue
  & icacls.exe $data /remove:g $installerSid /T /C | Out-Null
  if($LASTEXITCODE -ne 0){throw 'Falha ao revogar acesso temporario de inicializacao.'}
 }
 # initdb may set a protected DACL on the cluster; grant the dedicated LocalService SID explicitly.
 & icacls.exe $pgData /grant:r '*S-1-5-19:(OI)(CI)M' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' /T /C | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Falha ao proteger o cluster PostgreSQL.'}
 Add-Content (Join-Path $pgData 'postgresql.conf') @("listen_addresses = '127.0.0.1'","port = 55432","max_connections = 30","shared_buffers = '64MB'") -Encoding ASCII
 Write-Host '[tracking] Register PostgreSQL service'
 Run (Join-Path $pgBin 'pg_ctl.exe') @('register','-N',$pgService,'-D',$pgData,'-S','auto','-U','NT AUTHORITY\LocalService')
 Write-Host '[tracking] Start PostgreSQL service'
 StartIfStopped $pgService
 $env:PGPASSWORD=$adminSecret
 try{
  "CREATE ROLE artisys_tracking LOGIN PASSWORD '$dbSecret';" | & (Join-Path $pgBin 'psql.exe') -h 127.0.0.1 -p 55432 -U artisys_pg_admin -d postgres -v ON_ERROR_STOP=1
  if($LASTEXITCODE -ne 0){throw 'Falha ao criar role.'}
  Run (Join-Path $pgBin 'createdb.exe') @('-h','127.0.0.1','-p','55432','-U','artisys_pg_admin','-O','artisys_tracking','artisys_tracking')
 }finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
 [IO.File]::WriteAllText((Join-Path $data 'pg-admin.secret'),$adminSecret)
 [IO.File]::WriteAllText((Join-Path $data 'pg-app.secret'),$dbSecret)
 $config=Join-Path $data 'traccar.xml'
 $logs=XmlEscape (Join-Path $data 'logs\tracker-server.log')
 $xml=@"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd">
<properties>
<entry key='config.default'>./conf/default.xml</entry>
<entry key='database.driver'>org.postgresql.Driver</entry>
<entry key='database.url'>jdbc:postgresql://127.0.0.1:55432/artisys_tracking</entry>
<entry key='database.user'>artisys_tracking</entry>
<entry key='database.password'>$dbSecret</entry>
<entry key='database.registerUnknown'>false</entry>
<entry key='database.maxPoolSize'>10</entry>
<entry key='database.saveOriginal'>false</entry>
<entry key='protocols.enable'>osmand</entry>
<entry key='gt06.address'>127.0.0.1</entry>
<entry key='gt06.port'>5023</entry>
<entry key='teltonika.address'>127.0.0.1</entry>
<entry key='teltonika.port'>5027</entry>
<entry key='osmand.address'>127.0.0.1</entry>
<entry key='osmand.port'>5055</entry>
<entry key='web.address'>127.0.0.1</entry>
<entry key='web.port'>8082</entry>
<entry key='web.showUnknownDevices'>false</entry>
<entry key='geocoder.enable'>false</entry>
<entry key='geolocation.enable'>false</entry>
<entry key='logger.level'>warning</entry>
<entry key='logger.file'>$logs</entry>
<entry key='filter.enable'>true</entry>
<entry key='filter.duplicate'>true</entry>
<entry key='filter.invalid'>true</entry>
<entry key='report.periodLimit'>2678400</entry>
<entry key='report.maxPositions'>10000</entry>
</properties>
"@
 [IO.File]::WriteAllText($config,$xml,(New-Object Text.UTF8Encoding($false)))
 $tr=Join-Path $bin 'traccar'
 $java=Join-Path $bin 'java\bin\java.exe'
 $jar=Join-Path $tr 'tracker-server.jar'
 $args='-Xms64m -Xmx512m -jar "'+$jar+'" "'+$config+'"'
 $serviceXml=ServiceXml $service $java $args $tr
 $serviceXml=$serviceXml.Replace('</service>',"<depend>$pgService</depend></service>")
 [IO.File]::WriteAllText((Join-Path $bin 'tracking.xml'),$serviceXml)
 Write-Host '[tracking] Register WinSW Traccar service'
 Run (Join-Path $bin 'tracking.exe') @('install')
 Write-Host '[tracking] Start Traccar service'
 StartTracking
 ProvisionGps
 Copy-Item $PSCommandPath (Join-Path $bin 'tracking-service.ps1') -Force
 $job=New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument ('-NoProfile -ExecutionPolicy Bypass -File "'+(Join-Path $bin 'tracking-service.ps1')+'" -Action backup')
 $null=Register-ScheduledTask -TaskName 'ArtiSysTrackingBackup' -Action $job -Trigger (New-ScheduledTaskTrigger -Daily -At 3am) -User SYSTEM -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable) -Force
 Write-Host 'GPS configurado.'
}
elseif($Action -in @('hardware','phones')){
 $config=Join-Path $data 'traccar.xml'
 $original=[IO.File]::ReadAllText($config)
 if($original -notmatch "key='gt06.address'>127\.0\.0\.1<" -or $original -notmatch "key='teltonika.address'>127\.0\.0\.1<"){
  $original=$original.Replace('</properties>',"<entry key='gt06.address'>127.0.0.1</entry><entry key='teltonika.address'>127.0.0.1</entry></properties>")
  StopIfRunning $service
  [IO.File]::WriteAllText($config,$original)
 }
 SetProtocols ($Action -eq 'hardware')
 [IO.File]::WriteAllText((Join-Path $data 'protocol-mode.txt'),$Action)
}
elseif($Action -eq 'start'){Set-Service $pgService -StartupType Automatic;Set-Service $service -StartupType Automatic;StartTracking;$t=Get-Service $tunnelService -ErrorAction SilentlyContinue;if($t -and $t.StartType -ne 'Disabled'){StartIfStopped $tunnelService}}
elseif($Action -eq 'stop'){StopIfRunning $tunnelService;StopIfRunning $service;StopIfRunning $pgService;Set-Service $service -StartupType Manual;Set-Service $pgService -StartupType Manual;$t=Get-Service $tunnelService -ErrorAction SilentlyContinue;if($t -and $t.StartType -ne 'Disabled'){Set-Service $tunnelService -StartupType Manual}}
elseif($Action -eq 'tunnel'){
 if(!(Get-Service $service -ErrorAction SilentlyContinue)){throw 'Instale o rastreamento primeiro.'}
 $secure=Read-Host 'Token do tunel dedicado (rota exclusiva http://127.0.0.1:5055)' -AsSecureString
 $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
 try{$token=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr);if($token -notmatch '^[A-Za-z0-9_+/=.-]{20,8192}$'){throw 'Token invalido.'}
 [IO.File]::WriteAllText((Join-Path $data 'tunnel.secret'),$token)
 }finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr);$token=$null}
 $args='tunnel --no-autoupdate --loglevel error run --token-file "'+(Join-Path $data 'tunnel.secret')+'"'
 $xml=ServiceXml $tunnelService (Join-Path $bin 'cloudflared.exe') $args $bin
 [IO.File]::WriteAllText((Join-Path $bin 'tunnel.xml'),$xml)
 if(!(Get-Service $tunnelService -ErrorAction SilentlyContinue)){Run (Join-Path $bin 'tunnel.exe') @('install')}else{StopIfRunning $tunnelService;Set-Service $tunnelService -StartupType Automatic}
 StartIfStopped $tunnelService
}
elseif($Action -eq 'tunnel-stop'){StopIfRunning $tunnelService;Set-Service $tunnelService -StartupType Disabled}
elseif($Action -eq 'renew'){RenewToken}
elseif($Action -eq 'backup'){
 StartIfStopped $pgService
 $path=Join-Path $data ('backups\tracking-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.dump')
 $env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $data 'pg-app.secret'))
 try{Run (Join-Path $bin 'postgres\bin\pg_dump.exe') @('-h','127.0.0.1','-p','55432','-U','artisys_tracking','-Fc','-f',$path,'artisys_tracking')}finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
 Run (Join-Path $bin 'postgres\bin\pg_restore.exe') @('--list',$path) | Out-Null
 (Sha256 $path) | Set-Content "$path.sha256" -Encoding ASCII
 $external=[Environment]::GetEnvironmentVariable('ARTISYS_FROTA_BACKUP_DIR','Machine')
 if($external){Copy-Item -LiteralPath $path,"$path.sha256" -Destination $external -ErrorAction Stop}
 Write-Host "Backup de telemetria: $path"
}
elseif($Action -eq 'restore'){
 $file=if($RestoreFile){$RestoreFile}else{Read-Host 'Nome do arquivo .dump no diretorio de backups (sem caminho)'}
 if($file -notmatch '^tracking-[0-9]{8}-[0-9]{6}\.dump$'){throw 'Nome invalido.'}
 $path=Join-Path (Join-Path $data 'backups') $file
 if(!(Test-Path $path)){throw 'Backup nao encontrado.'}
 if(!$ConfirmRestore -and (Read-Host 'Digite RESTAURAR para substituir a telemetria atual') -ne 'RESTAURAR'){throw 'Cancelado'}
 if((Test-Path "$path.sha256") -and (Sha256 $path) -ne (Get-Content "$path.sha256")){throw 'Hash de telemetria invalido'}
 $hardware=[bool](Get-NetTCPConnection -State Listen -LocalPort 5023 -ErrorAction SilentlyContinue)
 $mode=Join-Path $data 'protocol-mode.txt'
 if(Test-Path $mode){$hardware=(Get-Content $mode) -eq 'hardware'}
 & $PSCommandPath -Action backup
 StopIfRunning $tunnelService;StopIfRunning $service
 $env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $data 'pg-app.secret'))
 try{Run (Join-Path $bin 'postgres\bin\pg_restore.exe') @('-h','127.0.0.1','-p','55432','-U','artisys_tracking','--clean','--if-exists','--single-transaction','--exit-on-error','-d','artisys_tracking',$path)}finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
 SetProtocols $hardware
}

elseif($Action -eq 'retention'){
 if($RetentionDays -eq 0){
  $raw=Read-Host 'Manter quantos dias de historico GPS (30 a 3650)?'
  if($raw -notmatch '^[0-9]{2,4}$'){throw 'Periodo invalido.'}
  $RetentionDays=[int]$raw
 }
 if($RetentionDays -lt 30 -or $RetentionDays -gt 3650){throw 'Periodo invalido.'}
 if(!$ConfirmRetention){
  Write-Host "Historico anterior a $RetentionDays dias sera removido do banco ativo. OS antigas podem perder o trajeto; backups anteriores podem manter os dados. Ultima posicao de cada dispositivo sera preservada."
  if((Read-Host 'Digite LIMPAR para confirmar') -ne 'LIMPAR'){throw 'Cancelado'}
 }
 $wasRunning=(Get-Service $service -ErrorAction Stop).Status -eq 'Running'
 StopIfRunning $service
 try{
  & $PSCommandPath -Action backup
  $env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $data 'pg-app.secret'))
  try{
   $sql=@"
BEGIN;
SET LOCAL statement_timeout='10min';
DELETE FROM tc_events WHERE eventtime < NOW() - make_interval(days => $RetentionDays);
DELETE FROM tc_positions p WHERE p.fixtime < NOW() - make_interval(days => $RetentionDays)
 AND NOT EXISTS (SELECT 1 FROM tc_devices d WHERE d.positionid=p.id)
 AND NOT EXISTS (SELECT 1 FROM tc_events e WHERE e.positionid=p.id);
COMMIT;
"@
   $sql | & (Join-Path $bin 'postgres\bin\psql.exe') -h 127.0.0.1 -p 55432 -U artisys_tracking -d artisys_tracking -v ON_ERROR_STOP=1
   if($LASTEXITCODE -ne 0){throw 'Falha na retencao: transacao nao concluida.'}
  }finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
  Write-Host 'Retencao aplicada. Backup de seguranca preservado.'
 }finally{if($wasRunning){StartTracking}}
}
)
  # Dollar quoting is constructed literally to avoid PowerShell interpolation.
  $sql=('DO $ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=''artisys_backup'') THEN CREATE ROLE artisys_backup LOGIN; END IF; END $; ALTER ROLE artisys_backup PASSWORD ''{0}''; GRANT pg_read_all_data TO artisys_backup;' -f $secret)
  $sql | & (Join-Path $bin 'postgres\bin\psql.exe') -h 127.0.0.1 -p 55432 -U artisys_pg_admin -d postgres -v ON_ERROR_STOP=1 | Out-Null
  if($LASTEXITCODE -ne 0){throw 'Falha ao criar credencial de backup somente leitura.'}
  $safe=ConvertFrom-SecureString (ConvertTo-SecureString $secret -AsPlainText -Force)
  [IO.File]::WriteAllText((Join-Path $env:LOCALAPPDATA 'ArtiSys-GPS-backup.dpapi'),$safe)
 }finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
}
function RenewToken {
 WaitApi
 $credential=Import-Clixml (Join-Path $data 'api-fleet.xml')
 $session=LoginGps $credential
 $token=Invoke-RestMethod "$api/session/token" -WebSession $session -Method Post -Body @{expiration=[DateTime]::UtcNow.AddYears(1).ToString('yyyy-MM-ddTHH:mm:ssZ')}
 $safe=ConvertFrom-SecureString (ConvertTo-SecureString $token -AsPlainText -Force)
 [IO.File]::WriteAllText((Join-Path $env:LOCALAPPDATA 'ArtiSys-GPS.dpapi'),$safe)
}
function SetProtocols([bool]$hardware){
 StartTracking
 WaitApi
 if(Test-Path $adminFile){$credential=Import-Clixml $adminFile}
 else{$credential=Get-Credential -Message 'Administrador local do Traccar existente'}
 $session=LoginGps $credential
 $rows=@((Invoke-RestMethod "$api/protocols" -WebSession $session) | Where-Object {$_.protocol -in @('gt06','teltonika')})
 if($rows.Count -ne 2){throw 'Protocolos GT06 e Teltonika indisponiveis'}
 $ports=@{gt06=5023;teltonika=5027}
 $transport=if($hardware){'TCP'}else{'DISABLED'}
 try{
  foreach($row in $rows){
   $body=@{port=$ports[$row.protocol];transport=$transport}|ConvertTo-Json
   $null=Invoke-RestMethod "$api/protocols/$($row.id)" -Method Put -WebSession $session -ContentType 'application/json' -Body $body
  }
  for($i=0;$i -lt 15;$i++){
   $listeners=@(Get-NetTCPConnection -State Listen -LocalPort 5023,5027 -ErrorAction SilentlyContinue)
   if($listeners | Where-Object {$_.LocalAddress -notin @('127.0.0.1','::1')}){throw 'Interface inesperada'}
   if($hardware -and ($listeners.LocalPort -contains 5023) -and ($listeners.LocalPort -contains 5027)){return}
   if(!$hardware -and !$listeners.Count){return}
   Start-Sleep 1
  }
  throw 'Falha ao verificar as portas'
 }catch{
  foreach($row in $rows){
   $null=Invoke-RestMethod "$api/protocols/$($row.id)" -Method Put -WebSession $session -ContentType 'application/json' -Body ($row|ConvertTo-Json)
  }
  throw
 }
}
if($Action -eq 'install'){
 if((Get-Service $service -ErrorAction SilentlyContinue) -or (Get-Service $pgService -ErrorAction SilentlyContinue)){throw 'Servicos existentes. Use Iniciar. Nao substituimos dados nem configuracoes automaticamente.'}
 foreach($f in @('traccar.zip','java.zip','winsw.exe','postgres.zip','cloudflared.exe','SHA256SUMS.txt')){if(!(Test-Path (Join-Path $PSScriptRoot $f))){throw "Pacote ausente: $f"}}
 foreach($line in Get-Content (Join-Path $PSScriptRoot 'SHA256SUMS.txt')){
  if($line -match '^([0-9A-Fa-f]{64})  ([A-Za-z0-9_.-]+)$'){
   $expected=$Matches[1];$name=$Matches[2];if((Sha256 (Join-Path $PSScriptRoot $name)) -ne $expected){throw "Pacote alterado: $name"}
  }else{throw 'Manifesto invalido.'}
 }
 if(Get-NetTCPConnection -State Listen -LocalPort 5055,8082,55432 -ErrorAction SilentlyContinue){throw 'Portas locais 5055, 8082 ou 55432 em uso. Nenhum servico existente sera alterado.'}
 if(Test-Path $pgData){throw 'Banco de telemetria existente: nao sera sobrescrito.'}
 New-Item -ItemType Directory -Force $bin | Out-Null
 LockDir $data
 New-Item -ItemType Directory -Force (Join-Path $data 'logs'),(Join-Path $data 'backups') | Out-Null
 Write-Host '[tracking] Expand Traccar archive'
 ExpandOnce 'traccar.zip' (Join-Path $bin 'traccar') 'tracker-server.jar'
 Write-Host '[tracking] Expand Java archive'
 ExpandOnce 'java.zip' (Join-Path $bin 'java') 'bin\java.exe'
 Write-Host '[tracking] Expand PostgreSQL archive'
 ExpandOnce 'postgres.zip' (Join-Path $bin 'postgres') 'bin\postgres.exe'
 Copy-Item (Join-Path $PSScriptRoot 'winsw.exe') (Join-Path $bin 'tracking.exe') -Force
 Copy-Item (Join-Path $PSScriptRoot 'winsw.exe') (Join-Path $bin 'tunnel.exe') -Force
 Copy-Item (Join-Path $PSScriptRoot 'cloudflared.exe') $bin -Force
 $pgBin=Join-Path $bin 'postgres\bin'
 $adminSecret=RandomSecret;$dbSecret=RandomSecret
 $pw=Join-Path $data 'init-pw.txt'
 # initdb drops the Administrators SID on Windows. Temporarily grant the installer user explicitly.
 $installerSid='*'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 & icacls.exe $data /grant:r "${installerSid}:(OI)(CI)M" | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Falha ao autorizar inicializacao do PostgreSQL.'}
 try{
  [IO.File]::WriteAllText($pw,$adminSecret)
  Write-Host '[tracking] Initialize PostgreSQL cluster'
  Run (Join-Path $pgBin 'initdb.exe') @('-D',$pgData,'-U','artisys_pg_admin','--pwfile',$pw,'--auth-host=scram-sha-256','--auth-local=scram-sha-256','--encoding=UTF8','--locale=C')
 }finally{
  Remove-Item $pw -Force -ErrorAction SilentlyContinue
  & icacls.exe $data /remove:g $installerSid /T /C | Out-Null
  if($LASTEXITCODE -ne 0){throw 'Falha ao revogar acesso temporario de inicializacao.'}
 }
 # initdb may set a protected DACL on the cluster; grant the dedicated LocalService SID explicitly.
 & icacls.exe $pgData /grant:r '*S-1-5-19:(OI)(CI)M' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' /T /C | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Falha ao proteger o cluster PostgreSQL.'}
 Add-Content (Join-Path $pgData 'postgresql.conf') @("listen_addresses = '127.0.0.1'","port = 55432","max_connections = 30","shared_buffers = '64MB'") -Encoding ASCII
 Write-Host '[tracking] Register PostgreSQL service'
 Run (Join-Path $pgBin 'pg_ctl.exe') @('register','-N',$pgService,'-D',$pgData,'-S','auto','-U','NT AUTHORITY\LocalService')
 Write-Host '[tracking] Start PostgreSQL service'
 StartIfStopped $pgService
 $env:PGPASSWORD=$adminSecret
 try{
  "CREATE ROLE artisys_tracking LOGIN PASSWORD '$dbSecret';" | & (Join-Path $pgBin 'psql.exe') -h 127.0.0.1 -p 55432 -U artisys_pg_admin -d postgres -v ON_ERROR_STOP=1
  if($LASTEXITCODE -ne 0){throw 'Falha ao criar role.'}
  Run (Join-Path $pgBin 'createdb.exe') @('-h','127.0.0.1','-p','55432','-U','artisys_pg_admin','-O','artisys_tracking','artisys_tracking')
 }finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
 [IO.File]::WriteAllText((Join-Path $data 'pg-admin.secret'),$adminSecret)
 [IO.File]::WriteAllText((Join-Path $data 'pg-app.secret'),$dbSecret)
 $config=Join-Path $data 'traccar.xml'
 $logs=XmlEscape (Join-Path $data 'logs\tracker-server.log')
 $xml=@"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd">
<properties>
<entry key='config.default'>./conf/default.xml</entry>
<entry key='database.driver'>org.postgresql.Driver</entry>
<entry key='database.url'>jdbc:postgresql://127.0.0.1:55432/artisys_tracking</entry>
<entry key='database.user'>artisys_tracking</entry>
<entry key='database.password'>$dbSecret</entry>
<entry key='database.registerUnknown'>false</entry>
<entry key='database.maxPoolSize'>10</entry>
<entry key='database.saveOriginal'>false</entry>
<entry key='protocols.enable'>osmand</entry>
<entry key='gt06.address'>127.0.0.1</entry>
<entry key='gt06.port'>5023</entry>
<entry key='teltonika.address'>127.0.0.1</entry>
<entry key='teltonika.port'>5027</entry>
<entry key='osmand.address'>127.0.0.1</entry>
<entry key='osmand.port'>5055</entry>
<entry key='web.address'>127.0.0.1</entry>
<entry key='web.port'>8082</entry>
<entry key='web.showUnknownDevices'>false</entry>
<entry key='geocoder.enable'>false</entry>
<entry key='geolocation.enable'>false</entry>
<entry key='logger.level'>warning</entry>
<entry key='logger.file'>$logs</entry>
<entry key='filter.enable'>true</entry>
<entry key='filter.duplicate'>true</entry>
<entry key='filter.invalid'>true</entry>
<entry key='report.periodLimit'>2678400</entry>
<entry key='report.maxPositions'>10000</entry>
</properties>
"@
 [IO.File]::WriteAllText($config,$xml,(New-Object Text.UTF8Encoding($false)))
 $tr=Join-Path $bin 'traccar'
 $java=Join-Path $bin 'java\bin\java.exe'
 $jar=Join-Path $tr 'tracker-server.jar'
 $args='-Xms64m -Xmx512m -jar "'+$jar+'" "'+$config+'"'
 $serviceXml=ServiceXml $service $java $args $tr
 $serviceXml=$serviceXml.Replace('</service>',"<depend>$pgService</depend></service>")
 [IO.File]::WriteAllText((Join-Path $bin 'tracking.xml'),$serviceXml)
 Write-Host '[tracking] Register WinSW Traccar service'
 Run (Join-Path $bin 'tracking.exe') @('install')
 Write-Host '[tracking] Start Traccar service'
 StartTracking
 ProvisionGps
 Copy-Item $PSCommandPath (Join-Path $bin 'tracking-service.ps1') -Force
 $job=New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument ('-NoProfile -ExecutionPolicy Bypass -File "'+(Join-Path $bin 'tracking-service.ps1')+'" -Action backup')
 $null=Register-ScheduledTask -TaskName 'ArtiSysTrackingBackup' -Action $job -Trigger (New-ScheduledTaskTrigger -Daily -At 3am) -User SYSTEM -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable) -Force
 Write-Host 'GPS configurado.'
}
elseif($Action -in @('hardware','phones')){
 $config=Join-Path $data 'traccar.xml'
 $original=[IO.File]::ReadAllText($config)
 if($original -notmatch "key='gt06.address'>127\.0\.0\.1<" -or $original -notmatch "key='teltonika.address'>127\.0\.0\.1<"){
  $original=$original.Replace('</properties>',"<entry key='gt06.address'>127.0.0.1</entry><entry key='teltonika.address'>127.0.0.1</entry></properties>")
  StopIfRunning $service
  [IO.File]::WriteAllText($config,$original)
 }
 SetProtocols ($Action -eq 'hardware')
 [IO.File]::WriteAllText((Join-Path $data 'protocol-mode.txt'),$Action)
}
elseif($Action -eq 'start'){Set-Service $pgService -StartupType Automatic;Set-Service $service -StartupType Automatic;StartTracking;$t=Get-Service $tunnelService -ErrorAction SilentlyContinue;if($t -and $t.StartType -ne 'Disabled'){StartIfStopped $tunnelService}}
elseif($Action -eq 'stop'){StopIfRunning $tunnelService;StopIfRunning $service;StopIfRunning $pgService;Set-Service $service -StartupType Manual;Set-Service $pgService -StartupType Manual;$t=Get-Service $tunnelService -ErrorAction SilentlyContinue;if($t -and $t.StartType -ne 'Disabled'){Set-Service $tunnelService -StartupType Manual}}
elseif($Action -eq 'tunnel'){
 if(!(Get-Service $service -ErrorAction SilentlyContinue)){throw 'Instale o rastreamento primeiro.'}
 $secure=Read-Host 'Token do tunel dedicado (rota exclusiva http://127.0.0.1:5055)' -AsSecureString
 $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
 try{$token=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr);if($token -notmatch '^[A-Za-z0-9_+/=.-]{20,8192}$'){throw 'Token invalido.'}
 [IO.File]::WriteAllText((Join-Path $data 'tunnel.secret'),$token)
 }finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr);$token=$null}
 $args='tunnel --no-autoupdate --loglevel error run --token-file "'+(Join-Path $data 'tunnel.secret')+'"'
 $xml=ServiceXml $tunnelService (Join-Path $bin 'cloudflared.exe') $args $bin
 [IO.File]::WriteAllText((Join-Path $bin 'tunnel.xml'),$xml)
 if(!(Get-Service $tunnelService -ErrorAction SilentlyContinue)){Run (Join-Path $bin 'tunnel.exe') @('install')}else{StopIfRunning $tunnelService;Set-Service $tunnelService -StartupType Automatic}
 StartIfStopped $tunnelService
}
elseif($Action -eq 'tunnel-stop'){StopIfRunning $tunnelService;Set-Service $tunnelService -StartupType Disabled}
elseif($Action -eq 'renew'){RenewToken}
elseif($Action -eq 'backup'){
 StartIfStopped $pgService
 $path=Join-Path $data ('backups\tracking-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.dump')
 $env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $data 'pg-app.secret'))
 try{Run (Join-Path $bin 'postgres\bin\pg_dump.exe') @('-h','127.0.0.1','-p','55432','-U','artisys_tracking','-Fc','-f',$path,'artisys_tracking')}finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
 Run (Join-Path $bin 'postgres\bin\pg_restore.exe') @('--list',$path) | Out-Null
 (Sha256 $path) | Set-Content "$path.sha256" -Encoding ASCII
 $external=[Environment]::GetEnvironmentVariable('ARTISYS_FROTA_BACKUP_DIR','Machine')
 if($external){Copy-Item -LiteralPath $path,"$path.sha256" -Destination $external -ErrorAction Stop}
 Write-Host "Backup de telemetria: $path"
}
elseif($Action -eq 'restore'){
 $file=if($RestoreFile){$RestoreFile}else{Read-Host 'Nome do arquivo .dump no diretorio de backups (sem caminho)'}
 if($file -notmatch '^tracking-[0-9]{8}-[0-9]{6}\.dump$'){throw 'Nome invalido.'}
 $path=Join-Path (Join-Path $data 'backups') $file
 if(!(Test-Path $path)){throw 'Backup nao encontrado.'}
 if(!$ConfirmRestore -and (Read-Host 'Digite RESTAURAR para substituir a telemetria atual') -ne 'RESTAURAR'){throw 'Cancelado'}
 if((Test-Path "$path.sha256") -and (Sha256 $path) -ne (Get-Content "$path.sha256")){throw 'Hash de telemetria invalido'}
 $hardware=[bool](Get-NetTCPConnection -State Listen -LocalPort 5023 -ErrorAction SilentlyContinue)
 $mode=Join-Path $data 'protocol-mode.txt'
 if(Test-Path $mode){$hardware=(Get-Content $mode) -eq 'hardware'}
 & $PSCommandPath -Action backup
 StopIfRunning $tunnelService;StopIfRunning $service
 $env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $data 'pg-app.secret'))
 try{Run (Join-Path $bin 'postgres\bin\pg_restore.exe') @('-h','127.0.0.1','-p','55432','-U','artisys_tracking','--clean','--if-exists','--single-transaction','--exit-on-error','-d','artisys_tracking',$path)}finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
 SetProtocols $hardware
}

elseif($Action -eq 'retention'){
 if($RetentionDays -eq 0){
  $raw=Read-Host 'Manter quantos dias de historico GPS (30 a 3650)?'
  if($raw -notmatch '^[0-9]{2,4}$'){throw 'Periodo invalido.'}
  $RetentionDays=[int]$raw
 }
 if($RetentionDays -lt 30 -or $RetentionDays -gt 3650){throw 'Periodo invalido.'}
 if(!$ConfirmRetention){
  Write-Host "Historico anterior a $RetentionDays dias sera removido do banco ativo. OS antigas podem perder o trajeto; backups anteriores podem manter os dados. Ultima posicao de cada dispositivo sera preservada."
  if((Read-Host 'Digite LIMPAR para confirmar') -ne 'LIMPAR'){throw 'Cancelado'}
 }
 $wasRunning=(Get-Service $service -ErrorAction Stop).Status -eq 'Running'
 StopIfRunning $service
 try{
  & $PSCommandPath -Action backup
  $env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $data 'pg-app.secret'))
  try{
   $sql=@"
BEGIN;
SET LOCAL statement_timeout='10min';
DELETE FROM tc_events WHERE eventtime < NOW() - make_interval(days => $RetentionDays);
DELETE FROM tc_positions p WHERE p.fixtime < NOW() - make_interval(days => $RetentionDays)
 AND NOT EXISTS (SELECT 1 FROM tc_devices d WHERE d.positionid=p.id)
 AND NOT EXISTS (SELECT 1 FROM tc_events e WHERE e.positionid=p.id);
COMMIT;
"@
   $sql | & (Join-Path $bin 'postgres\bin\psql.exe') -h 127.0.0.1 -p 55432 -U artisys_tracking -d artisys_tracking -v ON_ERROR_STOP=1
   if($LASTEXITCODE -ne 0){throw 'Falha na retencao: transacao nao concluida.'}
  }finally{Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
  Write-Host 'Retencao aplicada. Backup de seguranca preservado.'
 }finally{if($wasRunning){StartTracking}}
}
