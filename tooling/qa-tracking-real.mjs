import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createStandaloneHost} from '../runtime/host.mjs';
import {createTraccarClient} from '../runtime/traccar-client.mjs';

const base='http://127.0.0.1:8082/api';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function eventually(fn,label){for(let n=0;n<60;n++){try{const v=await fn();if(v)return v}catch{}await wait(1000)}throw Error('Timeout: '+label)}
await eventually(async()=> (await fetch(base+'/server',{signal:AbortSignal.timeout(3000)})).ok,'Traccar ready');
const password=randomUUID()+randomUUID(),email='qa-'+randomUUID()+'@example.invalid';
const user=await fetch(base+'/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'QA administrator',email,password})});
assert.ok(user.ok,'bootstrap Traccar HTTP '+user.status);
const session=await fetch(base+'/session',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email,password})});
assert.ok(session.ok,'Traccar login HTTP '+session.status);
const cookie=session.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
const tokenResult=await fetch(base+'/session/token',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({expiration:new Date(Date.now()+86400000).toISOString()})});
assert.ok(tokenResult.ok,'Traccar token HTTP '+tokenResult.status);
const token=await tokenResult.text();
const api=createTraccarClient({getConfig:async()=>({token,apiUrl:base,publicUrl:'https://gps.example.invalid'})});
assert.equal((await api.status()).online,true);
const dir=await mkdtemp(join(tmpdir(),'tracking-real-'));const h=await createStandaloneHost({dataDir:dir,trackingApi:api});
try{
 await h.backend.bootstrap({username:'qa',password});
 const login=await h.backend.login({username:'qa',password});
 const auth={sessionId:login.session.id,token:login.token};
 const call=(screenId,action,input)=>h.backend.action({screenId,action,input,auth});
 const load=screenId=>h.backend.load({screenId,auth});
 for(const [assetId,plate] of [['A','AAA1A11'],['B','BBB2B22']])await call('fleet','save',{assetId,plate,odometer:1000});
 const a=await call('tracking','link',{assetId:'A'}),b=await call('tracking','link',{assetId:'B'});
 assert.notEqual(a.identifier,b.identifier);
 assert.equal(JSON.stringify(await load('tracking')).includes(a.identifier),false);
 const from=new Date(Date.now()-300000).toISOString();
 async function send(id,lat,lon){const q=new URLSearchParams({id,lat:String(lat),lon:String(lon),timestamp:String(Math.floor(Date.now()/1000)),speed:'5',batt:'80'});return fetch('http://127.0.0.1:5055/?'+q,{signal:AbortSignal.timeout(5000)})}
 await send(a.identifier,-21.17,-47.81);await send(b.identifier,-21.19,-47.83);
 await eventually(async()=>{const r=await load('tracking');return r.rows.length===2&&r.rows.every(x=>x.payload.position)},'two GPS devices');
 const range={assetId:'A',from,to:new Date(Date.now()+1000).toISOString()};
 const history=await call('tracking','history',range);
 assert.ok(history.points.length>0,'persisted GPS history');
 assert.ok(history.points.every(x=>x.deviceId===a.deviceId));
 assert.ok((await call('tracking','export',range)).content.includes('latitude'));
 const fence=await call('tracking','geofence',{assetId:'A',name:'QA site',latitude:-21.17,longitude:-47.81,radius:150});
 assert.ok(fence.payload.geofenceId);
 const before=(await api.devices()).length;await send(randomUUID(),-21,-47).catch(()=>{});
 assert.equal((await api.devices()).length,before,'unknown device not registered');
 await call('tracking','revoke',{assetId:'A'});
 assert.equal((await api.devices()).find(x=>x.id===a.deviceId).disabled,true);
 const rotated=await call('tracking','link',{assetId:'A'});
 assert.equal(rotated.deviceId,a.deviceId);assert.notEqual(rotated.identifier,a.identifier);
 assert.equal((await load('fleet')).rows.find(x=>x.payload.assetId==='A').payload.odometer,1000);
 assert.ok((await call('tracking','history',range)).points.length>0,'history survived rotation');
 console.log('PASS: real Traccar, two OsmAnd devices, PostgreSQL history, export, geofence, unknown device, revoke, rotation, unchanged odometer');
}finally{await h.close();await rm(dir,{recursive:true,force:true})}
