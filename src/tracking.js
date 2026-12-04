import {createEntityRepository} from '../shared/core.mjs';
const need=(x,msg)=>{if(!x)throw Error(msg);return x};
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const date=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
export function positionView(p){
 if(!p||p.valid!==true||!finite(p.latitude)||!finite(p.longitude)||Math.abs(p.latitude)>90||Math.abs(p.longitude)>180)return null;
 const fixTime=date(p.fixTime);if(!fixTime)return null;
 const serverTime=date(p.serverTime);
 return {id:p.id,deviceId:p.deviceId,latitude:p.latitude,longitude:p.longitude,course:finite(p.course)&&p.course>=0&&p.course<=360?p.course%360:null,fixTime,serverTime,speedKmh:Math.round(Math.max(0,finite(p.speed)?p.speed:0)*185.2)/100,battery:finite(p.attributes?.batteryLevel)?Math.max(0,Math.min(100,p.attributes.batteryLevel)):null,delayed:!!serverTime&&Date.parse(serverTime)-Date.parse(fixTime)>30000,address:typeof p.address==='string'&&p.address.trim()?p.address.trim().slice(0,240):null};
}
const R=6371000,rad=x=>x*Math.PI/180;
export function distanceMeters(a,b){const dLat=rad(b.latitude-a.latitude),dLon=rad(b.longitude-a.longitude);const h=Math.sin(dLat/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(dLon/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
/* Nome legível da posição: endereço do Traccar quando o geocodificador está ativo; senão a cerca cadastrada mais próxima que contém o ponto. */
export function placeOf(position,areas=[]){
 if(!position)return null;if(position.address)return position.address;
 let best=null;for(const a of areas){const f=a?.payload??a;if(!finite(f?.latitude)||!finite(f?.longitude)||!finite(f?.radius))continue;const d=distanceMeters(position,f);if(d<=f.radius&&(!best||d<best.d))best={d,name:f.name};}
 return best?String(best.name):null;
}
export function trackingRange({from,to}={}){
 const a=date(from),b=date(to);if(!a||!b||b<=a)throw Error('Informe o período inicial e final.');
 if(Date.parse(b)-Date.parse(a)>31*86400000)throw Error('Consulte até 31 dias por vez.');
 return {from:a,to:b};
}
const identifier=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
const unavailable={status:async()=>({configured:false,online:false,publicUrl:''})};
const csvCell=x=>'"'+String(x??'').replaceAll('"','""')+'"';
const exportCsv=(header,rows)=>({filename:'rastreamento.csv',content:[header,...rows].map(r=>r.map(csvCell).join(';')).join('\n')});
export function createTrackingService({persistence,fleet,api=unavailable}){
 const links=createEntityRepository(persistence,{collection:'tracking.links',idOf:x=>x.assetId});
 const fences=createEntityRepository(persistence,{collection:'tracking.geofences'});
 const associations=createEntityRepository(persistence,{collection:'tracking.service-links'});
 let queue=Promise.resolve();const serial=fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p};
 const requireApi=async()=>{const s=await api.status();if(!s.online)throw Error('Configure e inicie o Traccar antes de continuar.');return s};
 const linkFor=async id=>need(await links.get(String(id??'')),'Dispositivo não vinculado.');
 const deviceFor=async id=>{const r=await linkFor(id);return r.payload.deviceId};
 async function load(){
  const [status,records,vehicles,areas,os]=await Promise.all([api.status(),links.list(),fleet.vehicles.list(),fences.list(),associations.list()]);
  let devices=[],positions=[],error='';
  if(status.online){try{[devices,positions]=await Promise.all([api.devices(),api.positions()])}catch(e){error=e.message}}
  let recentEvents=[];
  if(status.online&&!error&&api.recentEvents){const ids=records.filter(r=>r.payload.active).map(r=>r.payload.deviceId);if(ids.length)try{const to=new Date(),from=new Date(to.getTime()-15*60000);const list=await api.recentEvents(ids.slice(0,100),{from:from.toISOString(),to:to.toISOString()});const assets=new Map(records.map(r=>[r.payload.deviceId,r.payload.assetId]));recentEvents=list.filter(e=>assets.has(e.deviceId)&&['geofenceEnter','geofenceExit'].includes(e.type)).map(e=>({id:e.id,type:e.type,eventTime:date(e.eventTime),geofenceId:e.geofenceId,assetId:assets.get(e.deviceId)})).sort((a,b)=>String(b.eventTime).localeCompare(String(a.eventTime))).slice(0,50)}catch{}}
  const byAsset=new Map(vehicles.map(r=>[r.payload.assetId,r.payload]));
  const byDevice=new Map(devices.map(d=>[d.id,d]));const pos=new Map(positions.map(positionView).filter(Boolean).sort((a,b)=>a.fixTime.localeCompare(b.fixTime)).map(p=>[p.deviceId,p]));
  return {status,rows:records.map(r=>{const p=r.payload,d=byDevice.get(p.deviceId),v=byAsset.get(p.assetId),last=pos.get(p.deviceId)??null;const stale=!last||Date.now()-Date.parse(last.fixTime)>180000;return {id:r.id,version:r.version,payload:{assetId:p.assetId,deviceId:p.deviceId,active:p.active,plate:v?.plate??p.assetId,position:last,place:placeOf(last,areas),state:!p.active?'revoked':!status.online||error?'unavailable':!d?'missing':d.status!=='online'||stale?'offline':last.speedKmh>=3?'moving':'stopped',lastUpdate:date(d?.lastUpdate)}}}),vehicles:vehicles.filter(r=>!r.payload.archivedAt||records.some(l=>l.payload.assetId===r.payload.assetId)).map(r=>({assetId:r.payload.assetId,plate:r.payload.plate,archived:!!r.payload.archivedAt})),geofences:areas.map(r=>r.payload),associations:os.map(r=>r.payload),recentEvents,error};
 }
 async function history(input){
  await requireApi();const range=trackingRange(input),deviceId=await deviceFor(input.assetId);
  const [raw,trips,stops,events]=await Promise.all([api.history(deviceId,range),api.trips(deviceId,range),api.stops(deviceId,range),api.events(deviceId,range)]);
  const points=raw.filter(x=>x.deviceId===deviceId).map(positionView).filter(Boolean).sort((a,b)=>a.fixTime.localeCompare(b.fixTime));
  const unique=[...new Map(points.map(p=>[p.id,p])).values()];
  const safeReport=(r)=>({startTime:date(r.startTime),endTime:date(r.endTime),durationMs:finite(r.duration)?r.duration:0,distanceKm:finite(r.distance)?r.distance/1000:0,averageSpeedKmh:finite(r.averageSpeed)?r.averageSpeed*1.852:null,latitude:finite(r.latitude)?r.latitude:null,longitude:finite(r.longitude)?r.longitude:null,address:typeof r.address==='string'?r.address.slice(0,240):null,startAddress:typeof r.startAddress==='string'?r.startAddress.slice(0,240):null,endAddress:typeof r.endAddress==='string'?r.endAddress.slice(0,240):null});
  return {range,points:unique,trips:trips.filter(r=>r.deviceId===deviceId).map(safeReport),stops:stops.filter(r=>r.deviceId===deviceId).map(safeReport),events:events.filter(r=>r.deviceId===deviceId&&['geofenceEnter','geofenceExit'].includes(r.type)).map(r=>({id:r.id,type:r.type,eventTime:date(r.eventTime),geofenceId:r.geofenceId})),truncated:raw.length>=10000};
 }
 const actions={
  link:i=>serial(async()=>{
   const s=await requireApi(),assetId=String(i.assetId??'');
   const vehicle=need(await fleet.vehicles.get(assetId),'Veículo não encontrado.').payload,old=await links.get(assetId);
   if(vehicle.archivedAt)throw Error('Veículo arquivado não pode receber um novo rastreador.');
   if(old?.payload.active)throw Error('Veículo já vinculado.');
   const secret=identifier(),name=vehicle.plate+' · '+assetId;
   const remote=old?await api.updateDevice(old.payload.deviceId,{uniqueId:secret,disabled:false,name}):await api.createDevice({name,uniqueId:secret,disabled:false});
   try{await links.save({assetId,deviceId:remote.id,active:true,linkedAt:new Date().toISOString()},{expectedVersion:old?.version??0})}catch(e){await api.updateDevice(remote.id,{disabled:true}).catch(()=>{});throw e}
   return {assetId,identifier:secret,serverUrl:s.publicUrl||'',deviceId:remote.id};
  }),
  revoke:i=>serial(async()=>{await requireApi();const r=await linkFor(i.assetId);if(!r.payload.active)return {revoked:true};await api.updateDevice(r.payload.deviceId,{uniqueId:identifier(),disabled:true});await links.save({...r.payload,active:false,revokedAt:new Date().toISOString()},{expectedVersion:r.version});return {revoked:true}}),
  history,
  export:async i=>{const r=await history(i);if(r.truncated)throw Error('Período contém mais de 10 mil posições. Reduza o intervalo.');return exportCsv(['data GPS','latitude','longitude','km/h','bateria','recebimento'],r.points.map(p=>[p.fixTime,p.latitude,p.longitude,p.speedKmh,p.battery,p.serverTime]))},
  geofence:i=>serial(async()=>{
   await requireApi();const r=await linkFor(i.assetId);if(!r.payload.active)throw Error('Dispositivo revogado.');
   const name=String(i.name??'').trim(),lat=Number(i.latitude),lon=Number(i.longitude),radius=Number(i.radius);
   if(!name||name.length>120||i.latitude===''||i.longitude===''||!finite(lat)||!finite(lon)||Math.abs(lat)>90||Math.abs(lon)>180||!finite(radius)||radius<50||radius>10000)throw Error('Informe nome, coordenadas e raio entre 50 e 10.000 metros.');
   const remote=await api.createGeofence({name,area:'CIRCLE ('+lat+' '+lon+', '+radius+')'});
   try{await api.assignGeofence(r.payload.deviceId,remote.id);return await fences.save({id:String(remote.id),geofenceId:remote.id,assetId:r.payload.assetId,name,latitude:lat,longitude:lon,radius},{expectedVersion:0})}catch(e){await api.deleteGeofence(remote.id).catch(()=>{});throw e}
  }),
  associate:i=>serial(async()=>{
   const r=await linkFor(i.assetId),order=need(await persistence.getRecord('commercial.service-orders',String(i.orderId??'')),'OS comercial não encontrada.').payload;
   if(order.assetId!==r.payload.assetId)throw Error('A OS pertence a outro veículo.');
   const prior=await associations.get(order.id);let geofenceId=null;
   if(i.geofenceId){const f=need(await fences.get(String(i.geofenceId)),'Cerca não encontrada.').payload;if(f.assetId!==order.assetId)throw Error('A cerca pertence a outro veículo.');geofenceId=f.geofenceId;}
   return associations.save({id:order.id,assetId:order.assetId,deviceId:r.payload.deviceId,orderId:order.id,geofenceId},{expectedVersion:prior?.version??0});
  }),
  orderHistory:async i=>{
   const a=need(await associations.get(String(i.orderId??'')),'Vincule a OS ao rastreamento.').payload;
   const order=need(await persistence.getRecord('commercial.service-orders',a.orderId),'OS não encontrada.').payload;
   if(order.assetId!==a.assetId)throw Error('Vínculo inválido.');
   const from=order.startedAt,to=order.completedAt??new Date().toISOString();if(!from)throw Error('Inicie a OS para consultar o trajeto.');
   const r=await history({assetId:a.assetId,from,to});const events=a.geofenceId?r.events.filter(e=>e.geofenceId===a.geofenceId):[];return {...r,order:{id:order.id,arrival:events.find(e=>e.type==='geofenceEnter')?.eventTime??null,departure:[...events].reverse().find(e=>e.type==='geofenceExit')?.eventTime??null,estimatedDistanceKm:r.trips.reduce((n,t)=>n+t.distanceKm,0)}};
  }
 };
 return Object.freeze({screens:{tracking:{kind:'workspace',load,actions}}});
}
