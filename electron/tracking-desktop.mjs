import {safeStorage,shell} from 'electron';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createTraccarClient,validateTrackingConfig} from '../runtime/traccar-client.mjs';
const exec=promisify(execFile);
const ps=process.env.SystemRoot?join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'):'powershell.exe';
const literal=s=>"'"+String(s).replaceAll("'","''")+"'";
export function createDesktopTracking({dataDir,resourceDir}){
 const file=join(dataDir,'tracking-config.json'),script=join(resourceDir,'tracking-service.ps1');
 let cachedStatus=null,statusAt=0;
 async function getConfig(){
  try{const saved=JSON.parse(await readFile(file,'utf8'));if(!safeStorage.isEncryptionAvailable())return {};
   return {apiUrl:'http://127.0.0.1:8082/api',publicUrl:saved.publicUrl,token:safeStorage.decryptString(Buffer.from(saved.token,'base64'))};
  }catch{return {}}
 }
 async function configure(input){
  const config=validateTrackingConfig(input);
  if(!safeStorage.isEncryptionAvailable())throw Error('O Windows não disponibilizou armazenamento seguro de credenciais.');
  const candidate=createTraccarClient({getConfig:async()=>config});
  if(!(await candidate.status()).online)throw Error('Token inválido ou servidor local indisponível.');
  await mkdir(dataDir,{recursive:true});
  const tmp=file+'.new';
  await writeFile(tmp,JSON.stringify({publicUrl:config.publicUrl,token:safeStorage.encryptString(config.token).toString('base64')}),{mode:0o600});
  await rename(tmp,file);
 }
 async function status(){
  if(process.platform!=='win32')return {supported:false};
  if(cachedStatus&&Date.now()-statusAt<15000)return cachedStatus;
  const command="$ErrorActionPreference='Stop'; $names=@('ArtiSysTracking','ArtiSysTrackingPostgres','ArtiSysTrackingTunnel'); $r=@{}; foreach($n in $names){$s=Get-Service $n -ErrorAction SilentlyContinue; if($s){$r[$n]=[string]$s.Status}else{$r[$n]='NotInstalled'}}; $r|ConvertTo-Json -Compress";
  try{const {stdout}=await exec(ps,['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,timeout:8000});cachedStatus=JSON.parse(stdout);statusAt=Date.now();return cachedStatus}catch{return {supported:true,unavailable:true}}
 }
 let running=false;
 async function serviceControl(action){
  if(action==='status')return status();
  if(process.platform!=='win32'||!['install','start','stop','tunnel','tunnel-stop','backup','restore','retention','hardware','phones'].includes(action))throw Error('Operação não permitida.');
  if(running)throw Error('Já existe uma operação de serviço em andamento.');
  running=true;
  try{
   const arg='-NoProfile -ExecutionPolicy Bypass -File "'+script+'" -Action '+action;
   const command="$p=Start-Process -FilePath "+literal(ps)+" -ArgumentList "+literal(arg)+" -Verb RunAs -Wait -PassThru; exit $p.ExitCode";
   await exec(ps,['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,timeout:900000});
   cachedStatus=null;return status();
  }catch{throw Error('A operação foi cancelada ou falhou. Confira os serviços e o log local da instalação.')}
  finally{running=false}
 }
 async function approveStarter({deviceId,identity}){
  if(running||process.platform!=='win32'||!Number.isSafeInteger(deviceId)||deviceId<1||!/^[a-f0-9]{64}$/.test(identity))throw Error('Verificação local indisponível.')
  running=true
  try{
   const arg='-NoProfile -ExecutionPolicy Bypass -File "'+script+'" -Action starterCheck -DeviceId '+deviceId+' -Identity '+identity
   const command="$p=Start-Process -FilePath "+literal(ps)+" -ArgumentList "+literal(arg)+" -Verb RunAs -Wait -PassThru; exit $p.ExitCode"
   await exec(ps,['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,timeout:60000})
  }catch{throw Error('Verifique a aprovação técnica do FMB920, a fila de comandos e a confirmação do Windows.')}
  finally{running=false}
 }
 const api=createTraccarClient({getConfig,configure,serviceControl,approveStarter});
 return Object.freeze({api,configure:async input=>{await configure(input);return api.status()},status,serviceControl,openPanel:()=>shell.openExternal('http://127.0.0.1:8082')});
}
