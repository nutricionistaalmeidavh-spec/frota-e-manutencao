import React,{useEffect,useRef,useState,useMemo} from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {FileSource,PMTiles,Protocol} from 'pmtiles';
import './tracking.css';
import {TRACKING_POLL_MS} from '../src/dashboard.js';
import {QRCodeSVG} from 'qrcode.react';
import {trackingPairingUrl} from '../src/tracking-pairing.js';
const protocol=new Protocol();maplibregl.addProtocol('pmtiles',protocol.tile);
const fmtTime=x=>x?new Date(x).toLocaleString('pt-BR'):'—';
const fmtDuration=ms=>{const m=Math.round((ms??0)/60000);return Math.floor(m/60)+'h '+(m%60)+'min'};
const states={moving:'Em movimento',stopped:'Parado',offline:'Sem sinal recente',unavailable:'Servidor indisponível',missing:'Dispositivo ausente',revoked:'Revogado'};
const empty={type:'FeatureCollection',features:[]},noPoints=[];
function feature(type,coordinates,properties={}){return {type:'Feature',geometry:{type,coordinates},properties}}
function MapView({rows,points,playback,areas,mapFile,onError}){
 const el=useRef(null),map=useRef(null),ready=useRef(false),fitted=useRef(false),[mapError,setMapError]=useState('');
 const layers=useMemo(()=>{
  const base={version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#eaf0f3'}}]};
  if(mapFile){const source=new FileSource(mapFile),archive=new PMTiles(source);protocol.add(archive);base.sources.basemap={type:'vector',url:'pmtiles://'+source.getKey(),attribution:'© OpenStreetMap contributors · Protomaps'};base.layers.push(
   {id:'earth',type:'fill',source:'basemap','source-layer':'earth',paint:{'fill-color':'#eee9de'}},
   {id:'water',type:'fill',source:'basemap','source-layer':'water',paint:{'fill-color':'#add4e4'}},
   {id:'buildings',type:'fill',source:'basemap','source-layer':'buildings',minzoom:13,paint:{'fill-color':'#cfcbc3'}},
   {id:'roads',type:'line',source:'basemap','source-layer':'roads',paint:{'line-color':'#ffffff','line-width':['interpolate',['linear'],['zoom'],5,0.5,15,3]}}
  )}
  base.sources.telemetry={type:'geojson',data:empty};
  base.layers.push({id:'zones',type:'fill',source:'telemetry',filter:['==',['geometry-type'],'Polygon'],paint:{'fill-color':'#0d9488','fill-opacity':0.12}},
   {id:'zone-edge',type:'line',source:'telemetry',filter:['==',['geometry-type'],'Polygon'],paint:{'line-color':'#0d9488','line-width':2}},
   {id:'route',type:'line',source:'telemetry',filter:['==',['geometry-type'],'LineString'],paint:{'line-color':'#2563eb','line-width':4}},
   {id:'vehicles',type:'circle',source:'telemetry',filter:['==',['geometry-type'],'Point'],paint:{'circle-radius':7,'circle-stroke-width':2,'circle-stroke-color':'white','circle-color':['match',['get','state'],'moving','#16a34a','stopped','#d97706','playback','#2563eb','#64748b']}});
  return base;
 },[mapFile]);
 const features=useMemo(()=>{
  const result=rows.filter(r=>r.payload.active&&r.payload.position).map(r=>{const p=r.payload.position;return feature('Point',[p.longitude,p.latitude],{state:r.payload.state,label:r.payload.plate})});
  if(points.length>1)result.push(feature('LineString',points.map(p=>[p.longitude,p.latitude])));
  if(points.length&&points[playback]){const p=points[playback];result.push(feature('Point',[p.longitude,p.latitude],{state:'playback',label:'Reprodução'}))}
  for(const a of areas){const ring=[];const scale=Math.max(.05,Math.cos(a.latitude*Math.PI/180));for(let i=0;i<=64;i++){const angle=i/64*Math.PI*2;ring.push([a.longitude+Math.cos(angle)*a.radius/(111320*scale),a.latitude+Math.sin(angle)*a.radius/111320])}result.push(feature('Polygon',[ring],{label:a.name}))}
  return {type:'FeatureCollection',features:result};
 },[rows,points,playback,areas]);
 const latest=useRef(features);latest.current=features;
 const update=()=>{
  const m=map.current;if(!m||!ready.current)return;
  m.getSource('telemetry')?.setData(latest.current);
  if(!fitted.current&&latest.current.features.length){
   const coords=latest.current.features.flatMap(f=>f.geometry.type==='Point'?[f.geometry.coordinates]:f.geometry.type==='LineString'?f.geometry.coordinates:[]);
   if(coords.length){const bounds=new maplibregl.LngLatBounds();coords.forEach(c=>bounds.extend(c));m.fitBounds(bounds,{padding:55,maxZoom:15,duration:0});fitted.current=true}
  }
 };
 useEffect(()=>{
  setMapError('');ready.current=false;fitted.current=false;
  let m;try{m=new maplibregl.Map({container:el.current,style:layers,center:[-47.81,-21.17],zoom:8,attributionControl:true});map.current=m;m.addControl(new maplibregl.NavigationControl(),'top-right');m.on('load',()=>{ready.current=true;update()});m.on('error',e=>{if(e.error)setMapError('Mapa base indisponível. As posições continuam na tabela.')})}
  catch{setMapError('WebGL não disponível. Consulte as coordenadas na tabela.')}
  return()=>{ready.current=false;map.current=null;m?.remove()};
 },[layers]);
 useEffect(()=>{update()},[features]);
 useEffect(()=>{fitted.current=false;update()},[points]);
 return <div><div ref={el} className="tracking-map" aria-label="Mapa de rastreamento"/>{mapError&&<p role="status">{mapError}</p>}<button type="button" className="secondary" onClick={()=>{fitted.current=false;update()}}>Centralizar posições</button></div>;
}
const download=(r)=>{const url=URL.createObjectURL(new Blob(['\uFEFF',r.content],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=r.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
function toLocal(d){return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
export function TrackingWorkspace({backend,auth,initial}){
 const [data,setData]=useState(initial??null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[admin,setAdmin]=useState(false),[pair,setPair]=useState(null),[asset,setAsset]=useState(''),[token,setToken]=useState(''),[publicUrl,setPublicUrl]=useState(''),[mapFile,setMapFile]=useState(null),[history,setHistory]=useState(null),[from,setFrom]=useState(()=>toLocal(new Date(Date.now()-86400000))),[to,setTo]=useState(()=>toLocal(new Date())),[playback,setPlayback]=useState(0),[playing,setPlaying]=useState(false),[fence,setFence]=useState({name:'',latitude:'',longitude:'',radius:'150'}),[orderId,setOrderId]=useState(''),[orderFence,setOrderFence]=useState(''),[orders,setOrders]=useState([]);
 const mounted=useRef(true),inflight=useRef(false);
 const control=globalThis.artisys?.tracking;
 const refresh=async()=>{const d=await backend.load({screenId:'tracking',auth});if(mounted.current)setData(d);return d};
 useEffect(()=>{mounted.current=true;let alive=true,timer;
  backend.validate(auth).then(s=>{if(alive)setAdmin(!!s?.user?.roles?.includes('admin'))}).catch(()=>{});
  backend.load({screenId:'service-orders',auth}).then(r=>{if(alive)setOrders(r.rows.map(x=>x.payload))}).catch(()=>{});
  const poll=async()=>{if(!alive)return;if(!inflight.current){inflight.current=true;try{await refresh()}catch(e){if(alive)setError(e.message)}finally{inflight.current=false}}if(alive)timer=setTimeout(poll,TRACKING_POLL_MS)};
  poll();return()=>{alive=false;mounted.current=false;clearTimeout(timer)};
 },[backend,auth]);
 useEffect(()=>{if(!playing||!history?.points?.length)return;const id=setInterval(()=>setPlayback(v=>{if(v>=history.points.length-1){setPlaying(false);return v}return v+1}),400);return()=>clearInterval(id)},[playing,history]);
 const run=async(fn,{reload=true}={})=>{if(busy)return;setBusy(true);setError('');setNotice('');try{const result=await fn();if(reload)await refresh();return result}catch(e){setError(e.message)}finally{setBusy(false)}};
 const call=(action,input)=>backend.action({screenId:'tracking',action,input,auth});
 const range=()=>({assetId:asset,from:new Date(from).toISOString(),to:new Date(to).toISOString()});
 const showHistory=r=>{if(!r)return;setHistory(r);setPlayback(0);setPlaying(false)};
 const rows=data?.rows??[],status=data?.status??{},vehicles=data?.vehicles??[],linked=rows.find(r=>r.payload.assetId===asset)?.payload;
 const pairingUrl=pair?trackingPairingUrl(pair):null;
 const archived=vehicles.find(v=>v.assetId===asset)?.archived;
 const paired=rows.filter(r=>r.payload.active);
 const stats=['moving','stopped','offline'].map(s=>[states[s],rows.filter(r=>r.payload.state===s).length]);
 useEffect(()=>{if(!pair)return;const hide=()=>setPair(null);const timer=setTimeout(hide,120000);const onVisibility=()=>{if(document.hidden)hide()};document.addEventListener('visibilitychange',onVisibility);return()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',onVisibility)}},[pair]);
 const chooseAsset=v=>{setAsset(v);setPair(null);setHistory(null);setPlayback(0);setPlaying(false);setOrderId('');setOrderFence('')};
 const serviceAction=action=>run(()=>control.service(auth,action));
 return <section className="content-panel tracking-workspace">
 <div className="section-header"><div><h2>Localização da frota</h2><p>Atualização a cada 5 segundos. O GPS não altera o hodômetro registrado.</p></div><span className={'tracking-status '+(status.online?'online':'')}>{status.online?'Servidor conectado':status.configured?'Servidor indisponível':'Rastreamento não configurado'}</span></div>
 {error&&<div className="notice notice-error" role="alert">{error}</div>}{data?.error&&<p role="status">{data.error}</p>}{notice&&<div className="notice notice-success" role="status">{notice}</div>}
 {admin&&control&&<details className="tracking-settings" open={!status.configured?true:undefined}><summary>Configuração do rastreamento</summary><p>Instalação opcional. O banco operacional permanece local e o Traccar roda em serviço separado.</p>
 <div className="tracking-actions"><button className="secondary" disabled={busy} onClick={()=>serviceAction('install')}>Instalar serviços GPS</button><button className="secondary" disabled={busy} onClick={()=>serviceAction('start')}>Iniciar serviços</button><button className="secondary" disabled={busy} onClick={()=>{if(confirm('Interromper o recebimento de GPS?'))serviceAction('stop')}}>Parar serviços</button><button className="secondary" disabled={busy} onClick={()=>run(()=>control.panel(auth),{reload:false})}>Abrir painel Traccar local</button></div>
 <p>Serviços Windows: {status.service?.ArtiSysTracking??'—'} · PostgreSQL: {status.service?.ArtiSysTrackingPostgres??'—'} · Túnel: {status.service?.ArtiSysTrackingTunnel??'—'}</p>
 <p>Crie o administrador no painel local, desative registro público e gere um token de API. Nunca exponha a porta 8082.</p>
 <form className="tracking-fields" onSubmit={e=>{e.preventDefault();run(async()=>{await control.configure(auth,{token,publicUrl});setToken('');setNotice('Configuração salva com proteção do Windows.')})}}>
 <label>Token Traccar<input required type="password" autoComplete="off" value={token} onChange={e=>setToken(e.target.value)}/></label>
 <label>Endereço HTTPS do celular (opcional)<input type="url" placeholder="https://gps.empresa.com.br" value={publicUrl} onChange={e=>setPublicUrl(e.target.value)}/></label><button className="primary" disabled={busy||!token}>Salvar conexão</button></form>
 <p>URL atual: {status.publicUrl||'não definida'}. Cloudflare opcional: crie um túnel exclusivo com origem HTTP 127.0.0.1:5055, sem cache ou desafio interativo; use rate limit por IP. Nunca publique o painel.</p>
 <div className="tracking-actions"><button className="secondary" disabled={busy} onClick={()=>serviceAction('tunnel')}>Configurar túnel opcional</button><button className="secondary" disabled={busy} onClick={()=>serviceAction('tunnel-stop')}>Desativar túnel</button><button className="secondary" disabled={busy} onClick={()=>serviceAction('backup')}>Backup GPS</button><button className="secondary" disabled={busy} onClick={()=>{if(confirm('Restaurar telemetria exige confirmação adicional.'))serviceAction('restore')}}>Restaurar GPS</button><button className="secondary" disabled={busy} onClick={()=>{if(confirm('O administrador escolherá o período a manter e confirmará a limpeza no Windows. Será criado backup antes da exclusão. Continuar?'))serviceAction('retention')}}>Aplicar retenção GPS</button></div>
 </details>}
 {!status.configured&&(!control||!admin)&&<p>Configure o serviço pelo computador principal com um administrador.</p>}
 <div className="tracking-kpis">{stats.map(([label,n])=><div key={label}><span>{label}</span><strong>{n}</strong></div>)}<div><span>Dispositivos vinculados</span><strong>{paired.length}</strong></div></div>
 <label>Veículo<select value={asset} onChange={e=>chooseAsset(e.target.value)}><option value="">Selecione um caminhão</option>{vehicles.map(v=><option key={v.assetId} value={v.assetId}>{v.plate} · {v.assetId}</option>)}</select></label>
 {admin&&status.online&&asset&&<div className="tracking-actions">{linked?.active?<button className="secondary" disabled={busy} onClick={()=>{if(confirm('Revogar este identificador? O celular deixará de transmitir.'))run(async()=>{await call('revoke',{assetId:asset});setPair(null);setNotice('Dispositivo revogado.')})}}>Revogar dispositivo</button>:!archived&&<button className="primary" disabled={busy} onClick={()=>run(async()=>{const p=await call('link',{assetId:asset});setPair(p)})}>Vincular celular</button>}</div>}
 {pair&&<div className="tracking-pair"><h3>Configurar Traccar Client</h3><p>O identificador e o QR ficam visíveis por até dois minutos. Ocultá-los não revoga o dispositivo.</p><p>Instale o aplicativo oficial para Android ou iOS. Informe os dados abaixo e autorize localização em segundo plano durante o expediente. O identificador é um segredo; compartilhe apenas com o motorista responsável.</p><label>Identificador<input readOnly value={pair.identifier} onFocus={e=>e.target.select()}/></label><label>URL do servidor<input readOnly value={pair.serverUrl||'Configure primeiro o endereço HTTPS no desktop.'}/></label>{pairingUrl&&<div><QRCodeSVG value={pairingUrl} size={220} marginSize={4} level="M" role="img" aria-label="QR de configuração do Traccar Client"/><p>Abra o leitor QR dentro do Traccar Client e confira a configuração antes de ativar. Não compartilhe o QR publicamente.</p></div>}<p>Ative armazenamento offline e use intervalo inicial de 30–60 segundos. Confira a primeira posição na tabela. Este identificador não será mostrado novamente; para substituí-lo, revogue e vincule.</p><button className="secondary" onClick={()=>setPair(null)}>Ocultar credenciais</button></div>}
 <label>Mapa offline Protomaps (.pmtiles, opcional)<input type="file" accept=".pmtiles" onChange={e=>setMapFile(e.target.files?.[0]??null)}/></label>
 {!mapFile&&<p>Sem arquivo de mapa, são exibidas coordenadas e trajetos sobre fundo neutro, sem enviar a localização a terceiros.</p>}
 <MapView rows={rows} points={history?.points??noPoints} playback={playback} areas={data?.geofences??[]} mapFile={mapFile}/>
 <div className="table-scroll"><table><thead><tr><th>Veículo</th><th>Estado</th><th>Velocidade</th><th>Bateria</th><th>Último GPS</th><th>Coordenadas</th></tr></thead><tbody>{rows.map(r=>{const p=r.payload,pos=p.position;return <tr key={r.id} onClick={()=>chooseAsset(p.assetId)}><td><button className="secondary" onClick={()=>chooseAsset(p.assetId)}>{p.plate}</button></td><td>{states[p.state]??p.state}</td><td>{pos?pos.speedKmh+' km/h':'—'}</td><td>{pos?.battery!=null?pos.battery+'%':'—'}</td><td>{fmtTime(pos?.fixTime)}{pos?.delayed?' · recebido com atraso':''}</td><td>{pos?pos.latitude.toFixed(5)+', '+pos.longitude.toFixed(5):'—'}</td></tr>})}</tbody></table>{!rows.length&&<p>Nenhum dispositivo vinculado.</p>}</div>
 <h3>Alertas recentes de cercas (15 min)</h3>{data?.recentEvents?.length?data.recentEvents.map(e=><p key={e.id}>{fmtTime(e.eventTime)} · {e.assetId} · {e.type==='geofenceEnter'?'Entrada':'Saída'} · {data.geofences.find(f=>f.geofenceId===e.geofenceId)?.name??e.geofenceId}</p>):<p>Nenhum alerta recente.</p>}
 <h3>Histórico e deslocamentos</h3><div className="tracking-fields"><label>De<input type="datetime-local" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Até<input type="datetime-local" value={to} onChange={e=>setTo(e.target.value)}/></label><button className="primary" disabled={busy||!linked||!status.online||!from||!to} onClick={()=>run(async()=>showHistory(await call('history',range())),{reload:false})}>Consultar trajeto</button><button className="secondary" disabled={busy||!linked||!status.online} onClick={()=>run(async()=>download(await call('export',range())),{reload:false})}>Exportar CSV</button></div>
 {history&&<div>{history.order&&<p>OS: {history.order.id} · Chegada: {fmtTime(history.order.arrival)} · Saída: {fmtTime(history.order.departure)} · Distância estimada: {history.order.estimatedDistanceKm.toFixed(2)} km</p>}<p>{history.points.length} posições · {history.trips.reduce((n,x)=>n+x.distanceKm,0).toFixed(2)} km estimados · Em movimento: {fmtDuration(history.trips.reduce((n,x)=>n+x.durationMs,0))} · Paradas: {fmtDuration(history.stops.reduce((n,x)=>n+x.durationMs,0))}</p>{history.truncated&&<p role="alert">Limite de posições atingido. Consulte um intervalo menor.</p>}{history.points.length>0&&<><label>Reprodução · {fmtTime(history.points[playback]?.fixTime)}<input type="range" min="0" max={history.points.length-1} value={playback} onChange={e=>setPlayback(Number(e.target.value))}/></label><button className="secondary" onClick={()=>{if(playback===history.points.length-1)setPlayback(0);setPlaying(v=>!v)}}>{playing?'Pausar':'Reproduzir'}</button></>}<div className="table-scroll"><table><thead><tr><th>Tipo</th><th>Início</th><th>Fim</th><th>Duração</th><th>Distância</th></tr></thead><tbody>{[...history.trips.map(x=>({...x,kind:'Trajeto'})),...history.stops.map(x=>({...x,kind:'Parada'}))].sort((a,b)=>String(a.startTime).localeCompare(String(b.startTime))).map((x,i)=><tr key={i}><td>{x.kind}</td><td>{fmtTime(x.startTime)}</td><td>{fmtTime(x.endTime)}</td><td>{fmtDuration(x.durationMs)}</td><td>{x.distanceKm.toFixed(2)} km</td></tr>)}</tbody></table></div><h4>Entradas e saídas de cercas</h4>{history.events.length?history.events.map((e,i)=><p key={i}>{fmtTime(e.eventTime)} · {e.type==='geofenceEnter'?'Entrada':'Saída'} · {data?.geofences?.find(f=>f.geofenceId===e.geofenceId)?.name??e.geofenceId}</p>):<p>Nenhum evento no período.</p>}</div>}
 <h3>Cercas virtuais</h3>{data?.geofences?.map(f=><p key={f.id}>{f.name} · {f.assetId} · {f.radius} m</p>)}
 {admin&&linked?.active&&<form className="tracking-fields" onSubmit={e=>{e.preventDefault();run(async()=>{await call('geofence',{...fence,assetId:asset});setFence({name:'',latitude:'',longitude:'',radius:'150'});setNotice('Cerca criada.')})}}>{[['name','Nome'],['latitude','Latitude'],['longitude','Longitude'],['radius','Raio (m)']].map(([key,label])=><label key={key}>{label}<input required type={key==='name'?'text':'number'} step={key==='radius'?'1':'any'} value={fence[key]} onChange={e=>setFence(f=>({...f,[key]:e.target.value}))}/></label>)}<button type="button" className="secondary" disabled={!linked.position} onClick={()=>setFence(f=>({...f,latitude:String(linked.position.latitude),longitude:String(linked.position.longitude)}))}>Usar posição atual</button><button className="primary" disabled={busy||!status.online}>Criar cerca</button></form>}
 <h3>Ordens de serviço</h3><div className="tracking-fields"><label>OS do caminhão<select value={orderId} onChange={e=>setOrderId(e.target.value)}><option value="">Selecione</option>{orders.filter(o=>o.assetId===asset).map(o=><option key={o.id} value={o.id}>{o.description} · {o.status}</option>)}</select></label>{admin&&<label>Cerca de atendimento (opcional)<select value={orderFence} onChange={e=>setOrderFence(e.target.value)}><option value="">Sem cerca vinculada</option>{(data?.geofences??[]).filter(f=>f.assetId===asset).map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}{admin&&<button className="secondary" disabled={busy||!orderId||!linked} onClick={()=>run(async()=>{await call('associate',{assetId:asset,orderId,geofenceId:orderFence});setNotice('OS vinculada.')})}>Vincular à OS</button>}<button className="primary" disabled={busy||!orderId||!data?.associations?.some(x=>x.orderId===orderId)||!status.online} onClick={()=>run(async()=>showHistory(await call('orderHistory',{orderId})),{reload:false})}>Trajeto durante a OS</button></div>
 <p className="tracking-note">Rastreamento profissional com ciência dos motoristas. O histórico depende de GPS, bateria, dados e disponibilidade do computador; o celular não comprova sozinho a presença do caminhão.</p>
 </section>;
}
