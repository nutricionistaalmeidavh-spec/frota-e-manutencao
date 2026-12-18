param([ValidateSet('install','remove')][string]$Action='install',[string]$Address,[string]$Peer,[int]$ListenPort=51820,[string]$PeerPublicKey,[switch]$ConfirmVpn)
$ErrorActionPreference='Stop'
$principal=[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if(!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Execute como administrador.'}
if(!$ConfirmVpn){throw 'Confirme a configuracao explicitamente.'}
$wg=Join-Path $env:ProgramFiles 'WireGuard\wg.exe'
$wireguard=Join-Path $env:ProgramFiles 'WireGuard\wireguard.exe'
$root=Join-Path $env:ProgramFiles 'ArtiSys Frota VPN'
$public=Join-Path $root 'public.json'
$tunnel='ArtiSysFrotaGPS'
$service='WireGuardTunnel$'+$tunnel
$rules=@('ArtiSysFrotaVPN-UDP','ArtiSysFrotaVPN-TCP')
if(!(Test-Path $wg) -or !(Test-Path $wireguard)){throw 'Instale WireGuard oficial (gratuito) antes. Nenhum download automatico.'}
function Remove-Owned {
 if(Get-Service -Name $service -ErrorAction SilentlyContinue){
  $process=Start-Process $wireguard -ArgumentList ('/uninstalltunnelservice '+$tunnel) -Wait -PassThru
  if($process.ExitCode -ne 0){throw 'Falha ao remover tunnel.'}
 }
 foreach($r in $rules){Remove-NetFirewallRule -Name $r -ErrorAction SilentlyContinue}
}
if($Action -eq 'remove'){
 if(!(Test-Path $public)){throw 'Nenhuma VPN criada por este assistente; nao alteramos VPNs externas.'}
 Remove-Owned
 Remove-Item -LiteralPath (Join-Path $root ($tunnel+'.conf')),$public -Force -ErrorAction SilentlyContinue
 exit
}
function IpValue($v){
 if($v -notmatch '^\d{1,3}(\.\d{1,3}){3}$'){throw 'IP invalido.'}
 $o=@($v.Split('.')|ForEach-Object {[int]$_})
 if(@($o|Where-Object {$_ -gt 255}).Count -gt 0){throw 'IP invalido.'}
 if(!($o[0] -eq 10 -or ($o[0] -eq 172 -and $o[1] -ge 16 -and $o[1] -le 31) -or ($o[0] -eq 192 -and $o[1] -eq 168))){throw 'Use IP privado.'}
 return ([long]$o[0]*16777216+$o[1]*65536+$o[2]*256+$o[3])
}
$a=IpValue $Address;$b=IpValue $Peer
if($a -eq $b -or [Math]::Floor($a/4) -ne [Math]::Floor($b/4) -or $a%4 -in @(0,3) -or $b%4 -in @(0,3)){throw 'Use dois enderecos utilizaveis da mesma rede /30.'}
if($ListenPort -lt 1024 -or $ListenPort -gt 65535 -or $ListenPort -in @(5023,5027) -or $PeerPublicKey -cnotmatch '^[A-Za-z0-9+/]{43}=$' -or [Convert]::FromBase64String($PeerPublicKey).Length -ne 32){throw 'Porta ou chave publica invalida.'}
if((Get-Service -Name $service -ErrorAction SilentlyContinue) -or (Test-Path $public) -or (Get-NetFirewallRule -Name $rules -ErrorAction SilentlyContinue)){throw 'Configuracao existente. Remova explicitamente antes de modificar.'}
if(Get-NetIPAddress -AddressFamily IPv4 -IPAddress $Address -ErrorAction SilentlyContinue){throw 'IP da VPN ja utilizado.'}
if(Get-NetUDPEndpoint -LocalPort $ListenPort -ErrorAction SilentlyContinue){throw 'Porta UDP ja utilizada.'}
if(!(Test-Path $root)){New-Item -ItemType Directory $root|Out-Null}
# Program Files inherits read access for ordinary users. Restrict the private configuration before creating it.
$acl=Get-Acl $root
$acl.SetAccessRuleProtection($true,$false)
foreach($ace in @($acl.Access)){$acl.RemoveAccessRuleAll($ace)}
foreach($sid in @('S-1-5-18','S-1-5-32-544')){
 $id=[Security.Principal.SecurityIdentifier]::new($sid)
 $acl.AddAccessRule(([Security.AccessControl.FileSystemAccessRule]::new($id,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
}
# Directory traversal/read for public status only: private config gets its own stricter ACL below.
$id=[Security.Principal.SecurityIdentifier]::new('S-1-5-32-545')
$acl.AddAccessRule(([Security.AccessControl.FileSystemAccessRule]::new($id,'ReadAndExecute','None','None','Allow')))
Set-Acl $root $acl
$conf=Join-Path $root ($tunnel+'.conf')
try{
 $private=(& $wg genkey).Trim()
 if($LASTEXITCODE -ne 0 -or !$private){throw 'Falha ao gerar chave.'}
 $serverPub=($private|& $wg pubkey).Trim()
 if($LASTEXITCODE -ne 0 -or !$serverPub){throw 'Falha ao derivar chave publica.'}
 $config="[Interface]`nPrivateKey = $private`nAddress = $Address/30`nListenPort = $ListenPort`n`n[Peer]`nPublicKey = $PeerPublicKey`nAllowedIPs = $Peer/32`n"
 [IO.File]::WriteAllText($conf,$config,[Text.Encoding]::ASCII)
 $private=$null;$config=$null
 $p=Start-Process $wireguard -ArgumentList ('/installtunnelservice "'+$conf+'"') -PassThru -Wait
 if($p.ExitCode -ne 0){throw 'WireGuard recusou configuracao.'}
 for($i=0;$i -lt 20;$i++){if(Get-NetIPAddress -IPAddress $Address -ErrorAction SilentlyContinue){break};Start-Sleep -Seconds 1}
 if(!(Get-NetIPAddress -IPAddress $Address -ErrorAction SilentlyContinue)){throw 'Interface VPN nao inicializou.'}
 New-NetFirewallRule -Name $rules[0] -DisplayName 'ArtiSys GPS VPN WireGuard' -Direction Inbound -Action Allow -Protocol UDP -LocalPort $ListenPort|Out-Null
 New-NetFirewallRule -Name $rules[1] -DisplayName 'ArtiSys GPS somente peer privado' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5023,5027 -LocalAddress $Address -RemoteAddress $Peer -InterfaceAlias $tunnel|Out-Null
 [IO.File]::WriteAllText($public,(@{address=$Address;peer=$Peer;listenPort=$ListenPort;serverPublicKey=$serverPub}|ConvertTo-Json -Compress))
 $pubAcl=Get-Acl $public
 $pubAcl.AddAccessRule(([Security.AccessControl.FileSystemAccessRule]::new($id,'Read','Allow')))
 Set-Acl $public $pubAcl
}catch{
 try{Remove-Owned;Remove-Item -LiteralPath $conf,$public -Force -ErrorAction SilentlyContinue}catch{throw 'Falha de reversao da VPN; confira o servico e as regras ArtiSysFrotaVPN.'}
 throw
}
