# Run from the already installed, trusted server directory, as the owning Windows administrator.
param([Parameter(Mandatory=$true)][string]$Packages,[Parameter(Mandatory=$true)][string]$DesktopExe,[Parameter(Mandatory=$true)][string]$DataDir,[switch]$ConfirmUpdate)
$ErrorActionPreference='Stop'
$name='ArtiSysFrotaServer'
$target=Join-Path $env:ProgramFiles 'ArtiSys Frota Server'
$principal=[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if(!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Execute como administrador.'}
if(!$ConfirmUpdate){throw 'Confirme explicitamente -ConfirmUpdate. Nenhum download ou instalacao foi iniciado.'}
if((Resolve-Path $PSScriptRoot).Path -ne (Resolve-Path $target).Path){throw 'Execute somente o script instalado no servidor confiavel.'}
$DataDir=(Resolve-Path -LiteralPath $DataDir).Path
$DesktopExe=(Resolve-Path -LiteralPath $DesktopExe).Path
$desktop=Split-Path -Parent $DesktopExe
if(!(Test-Path (Join-Path $desktop 'resources\app.asar')) -or [IO.Path]::GetExtension($DesktopExe) -ne '.exe'){throw 'Selecione o executavel instalado do Frota.'}
if($DataDir.StartsWith($desktop+'\',[StringComparison]::OrdinalIgnoreCase) -or $desktop.StartsWith($DataDir+'\',[StringComparison]::OrdinalIgnoreCase) -or $DataDir -eq $desktop){throw 'Banco e instalador devem estar separados.'}
if($desktop -eq $target -or $desktop.StartsWith($target+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Diretorio desktop incorreto.'}
$marker=Join-Path $DataDir 'service-managed.json'
$endpoint=Join-Path $DataDir 'service-endpoint.json'
$maintenance=Join-Path $DataDir 'update-maintenance.json'
$registered=Get-Content -LiteralPath $marker -Raw|ConvertFrom-Json
if($registered.service -ne $name -or (Resolve-Path -LiteralPath $registered.dataDir).Path -ne $DataDir){throw 'Marcador nao corresponde ao servico.'}
$svc=Get-CimInstance Win32_Service -Filter "Name='$name'"
if(!$svc -or $svc.PathName.Trim('"') -ne (Join-Path $target 'FrotaServer.exe')){throw 'Servico nao corresponde ao local esperado.'}
$owner=$svc.StartName
if($owner.StartsWith('.\')){$owner=$env:COMPUTERNAME+'\'+$owner.Substring(2)}
$ownerSid=([Security.Principal.NTAccount]::new($owner)).Translate([Security.Principal.SecurityIdentifier]).Value
if($ownerSid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value){throw 'Use a mesma conta Windows do servico, elevada como administrador.'}
if($svc.State -ne 'Running'){throw 'Inicie o servidor antes da atualizacao.'}
$pkg=Get-Content (Join-Path $target 'package.json') -Raw|ConvertFrom-Json
if($registered.version -ne $pkg.version){throw 'Marcador e pacote atual incompativeis.'}
if(Test-Path $maintenance){throw 'Atualizacao anterior incompleta. Confira o diretorio de recuperacao antes de continuar.'}
& (Join-Path $target 'node.exe') (Join-Path $target 'tooling\managed-update.mjs') desktop (Join-Path $desktop 'resources\app.asar') $pkg.version $pkg.frotaEdition
if($LASTEXITCODE -ne 0){throw 'Desktop atual incompativel.'}
$id='update-'+[Guid]::NewGuid().ToString('N')
$work=Join-Path $env:ProgramFiles ('ArtiSys Frota Maintenance '+$id)
$lock=[IO.File]::Open((Join-Path $env:ProgramFiles 'ArtiSys-Frota-maintenance.lock'),'OpenOrCreate','ReadWrite','None')
$serverOld=Join-Path $work 'server-old'
$desktopOld=Join-Path $work 'desktop-old'
$newServer=Join-Path $work 'candidate'
$source=Join-Path $work 'packages'
$stopped=$false;$savedDesktop=$false;$swapped=$false;$started=$false;$committed=$false;$marked=$false
function Stop-Frota {
 Stop-Service $name -ErrorAction Stop
 (Get-Service $name).WaitForStatus('Stopped',[TimeSpan]::FromSeconds(60))
}
function Start-Frota([string]$version,[bool]$probe) {
 Start-Service $name
 (Get-Service $name).WaitForStatus('Running',[TimeSpan]::FromSeconds(60))
 for($i=0;$i -lt 60;$i++){
  if(Test-Path $endpoint){
   try{
    & (Join-Path $target 'node.exe') (Join-Path $target 'tooling\managed-update.mjs') health $DataDir $version $pkg.frotaEdition ($probe.ToString().ToLowerInvariant()) 2>$null
    if($LASTEXITCODE -eq 0){return}
   }catch{}
  }
  Start-Sleep -Seconds 1
 }
 throw 'Servidor nao confirmou a versao e o estado esperados.'
}
function Write-Marker([string]$version){
 $registered.version=$version
 $tmp=$marker+'.tmp'
 [IO.File]::WriteAllText($tmp,($registered|ConvertTo-Json -Compress))
 Move-Item -LiteralPath $tmp -Destination $marker -Force
}
try{
 New-Item -ItemType Directory $work,$source,$newServer|Out-Null
 Set-Location -LiteralPath $work
 # Only copy explicitly named release assets, then verify the protected copies.
 Copy-Item -LiteralPath (Join-Path $Packages 'MANAGED-UPDATE.json'),(Join-Path $Packages 'ArtiSys-Frota-Server.zip') -Destination $source
 $installers=@(Get-ChildItem -LiteralPath $Packages -Filter 'ArtiSys-Frota-Setup-*.exe' -File)
 if($installers.Count -ne 1){throw 'Separe exatamente um instalador e o ZIP correspondente.'}
 Copy-Item -LiteralPath $installers[0].FullName -Destination $source
 $verified=& (Join-Path $target 'node.exe') (Join-Path $target 'tooling\managed-update.mjs') verify $source $pkg.version $pkg.frotaEdition
 if($LASTEXITCODE -ne 0){throw 'Conjunto nao autenticado.'}
 $release=$verified|ConvertFrom-Json
 Expand-Archive -LiteralPath (Join-Path $source $release.server) -DestinationPath $newServer
 $candidate=Get-Content (Join-Path $newServer 'package.json') -Raw|ConvertFrom-Json
 if($candidate.version -ne $release.version -or $candidate.frotaEdition -ne $pkg.frotaEdition){throw 'Pacote de servidor incompativel.'}
 foreach($part in @('node.exe','FrotaServer.exe','runtime\service.mjs','dist\index.html','tooling\managed-update.mjs')){if(!(Test-Path (Join-Path $newServer $part))){throw 'Pacote incompleto.'}}
 # The user closes the desktop and confirms maintenance before the service is interrupted.
 if(Get-Process -ErrorAction SilentlyContinue|Where-Object {$_.Path -eq $DesktopExe}){throw 'Feche o desktop completamente e execute novamente.'}
 [IO.File]::WriteAllText($maintenance,(@{id=$id;work=$work;oldVersion=$pkg.version;version=$release.version}|ConvertTo-Json -Compress))
 $marked=$true
 Stop-Frota;$stopped=$true
 if(Test-Path $endpoint){throw 'Servidor nao encerrou o canal local de forma limpa.'}
 & (Join-Path $target 'node.exe') (Join-Path $target 'tooling\managed-update.mjs') snapshot $DataDir $id
 if($LASTEXITCODE -ne 0){throw 'Backup validado obrigatorio falhou.'}
 & (Join-Path $newServer 'node.exe') (Join-Path $newServer 'tooling\managed-update.mjs') probe $DataDir $id (Join-Path $work 'probe')
 if($LASTEXITCODE -ne 0){throw 'Nova versao nao passou na copia isolada do banco.'}
 Copy-Item -LiteralPath $desktop -Destination $desktopOld -Recurse
 $savedDesktop=$true
 Copy-Item -LiteralPath (Join-Path $target 'FrotaServer.xml') -Destination $newServer
 Move-Item -LiteralPath $target -Destination $serverOld
 $swapped=$true
 Move-Item -LiteralPath $newServer -Destination $target
 # Explicitly confirmed signed installer; /D must be last. Do not start the GUI during maintenance.
 $process=Start-Process -FilePath (Join-Path $source $release.installer) -ArgumentList ('/S /D='+$desktop) -PassThru -Wait
 if($process.ExitCode -ne 0 -or !(Test-Path (Join-Path $desktop 'resources\app.asar'))){throw 'Instalador desktop falhou.'}
 & (Join-Path $target 'node.exe') (Join-Path $target 'tooling\managed-update.mjs') desktop (Join-Path $desktop 'resources\app.asar') $release.version $release.edition
 if($LASTEXITCODE -ne 0){throw 'Desktop instalado nao confirma a versao.'}
 Write-Marker $release.version
 # Probe the service with all mutation, mobile access and GPS relay disabled.
 Start-Frota $release.version $true;$started=$true
 Stop-Frota;$started=$false
 # Commit point: no automatic data rollback after enabling real clients.
 Remove-Item -LiteralPath $maintenance -Force
 $marked=$false;$committed=$true
 Start-Frota $release.version $false
 Write-Host "Atualizacao concluida. Backup $id e arquivos anteriores preservados em $work."
}catch{
 $failure=$_
 if(!$committed){
  try{
   if($stopped -and (Get-Service $name).Status -ne 'Stopped'){Stop-Frota}
   if($swapped){
    if(Test-Path $target){Move-Item -LiteralPath $target -Destination (Join-Path $work 'server-failed')}
    Move-Item -LiteralPath $serverOld -Destination $target
   }
   if($savedDesktop){
    if(Test-Path $desktop){Move-Item -LiteralPath $desktop -Destination ($desktop+'.failed-'+$id)}
    Copy-Item -LiteralPath $desktopOld -Destination $desktop -Recurse
   }
   if($stopped){Write-Marker $pkg.version}
   if($marked){Remove-Item -LiteralPath $maintenance -Force}
   if($stopped){Start-Frota $pkg.version $false}
  }catch{throw "Falha de reversao. Nao reabra o sistema. Preserve $work e o backup $id. $($_.Exception.Message)"}
 }else{throw "Pacotes atualizados, mas a inicializacao normal falhou. Banco preservado; nao restaure automaticamente. Backup $id, pasta $work. $($failure.Exception.Message)"}
 throw $failure
}finally{$lock.Dispose()}
