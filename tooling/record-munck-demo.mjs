import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,rename,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {chromium} from '@playwright/test';
import {createStandaloneHost} from '../runtime/host.mjs';
import {createTraccarClient} from '../runtime/traccar-client.mjs';
import {DEMO_VEHICLES as GPS_SCENARIO,demoFrame,sendDemoPosition} from './tracking-demo.mjs';
import {mock} from 'node:test';
const names=['MUNCK 01','MUNCK 02','MUNCK 03','MUNCK 04','MUNCK 05'];
const plates=['FKR4E21','GBD7J63','EQP2C19','FTA9B44','DHL3F08'];
const makers=['Volkswagen','Mercedes-Benz','Volvo','Ford','Iveco'];
const models=['Constellation 24.280','Atego 2430','VM 270','Cargo 2429','Tector 240E28'];
const cranes=['Madal MD 25','Masal MS 18','Hyva HB 20','Madal MD 15','Masal MS 16'];
const capacities=[25000,18000,20000,15000,16000];
const clients=['Construtora Vale do Ipê','Galpões Serra Azul','Metalúrgica Jardim Sul','Usina Boa Vereda','Logística Cedro Novo'];
const operators=['Roberto Martins','Carlos Ferreira','André Ribeiro','Paulo Nogueira','Lucas Almeida'];
const sites=['Distrito Industrial, Ribeirão Preto','Jardim América, Ribeirão Preto','Bonfim Paulista, Ribeirão Preto','Ribeirânia, Ribeirão Preto','Vila Elisa, Ribeirão Preto'];
const DEMO_VEHICLES=GPS_SCENARIO.map((p,i)=>({...p,assetId:names[i],plate:plates[i]}));
const gpsId=new Map(GPS_SCENARIO.map((p,i)=>[p.assetId,names[i]]));
const realNow=Date.now();
const dateAt=(months,day=1,hour=12)=>{const d=new Date(realNow);return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+months,day,hour)).toISOString()};
async function withFixtureClock(iso,fn){mock.timers.enable({apis:['Date'],now:new Date(iso)});try{return await fn()}finally{mock.timers.reset()}}

const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<75;i++){try{const v=await fn();if(v)return v}catch{}await wait(1000)}throw Error('Timeout: '+label)}
const base='http://127.0.0.1:8082/api',password=randomUUID()+randomUUID(),email='demo-'+randomUUID()+'@example.invalid';
await until(async()=> (await fetch(base+'/server',{signal:AbortSignal.timeout(3000)})).ok,'Traccar ready');
const user=await fetch(base+'/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Demo administrator',email,password})});
assert.ok(user.ok,'Traccar bootstrap '+user.status);
const session=await fetch(base+'/session',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email,password})});
assert.ok(session.ok,'Traccar login '+session.status);
const cookie=session.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
const tr=await fetch(base+'/session/token',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({expiration:new Date(Date.now()+86400000).toISOString()})});
assert.ok(tr.ok,'Traccar token '+tr.status);
const token=await tr.text(),api=createTraccarClient({getConfig:async()=>({token,apiUrl:base})});
assert.equal((await api.status()).online,true);
assert.equal((await api.devices()).length,0,'Only an empty disposable Traccar may be used');
const dir=await mkdtemp(join(tmpdir(),'artisys-demo-')),out=resolve('demo-artifacts');
await mkdir(out,{recursive:true});
const host=await createStandaloneHost({dataDir:dir,trackingApi:api});
let browser,context,timer,inflight=Promise.resolve(),telemetryError=null;
try{
 await host.backend.bootstrap({username:'admin',password});
 const login=await host.backend.login({username:'admin',password}),auth={sessionId:login.session.id,token:login.token};
 const call=(screenId,action,input)=>host.backend.action({screenId,action,input,auth});
 const load=screenId=>host.backend.load({screenId,auth});
 const links=new Map();
 const day=new Date().toISOString().slice(0,10),past=new Date(Date.now()-86400000*7).toISOString().slice(0,10),future=new Date(Date.now()+86400000*20).toISOString().slice(0,10);
 await call('settings','saveCompany',{name:'Locadora Horizonte Munck',address:'Ribeirão Preto - SP'});
 for(const [i,v] of DEMO_VEHICLES.entries()){
  const km=84000+i*12500;
  await call('fleet','save',{assetId:v.assetId,plate:v.plate,manufacturer:makers[i],model:models[i],odometer:km,hourmeter:1800+i*530,year:2020+i});
  links.set(v.assetId,await call('tracking','link',{assetId:v.assetId}));
  await call('equipment','save',{id:'EQ-'+i,assetId:v.assetId,name:cranes[i],serialNumber:'MH-202'+i+'-184',hourmeter:900+i*100,capacityKg:capacities[i]});
  await call('equipment','inspect',{id:'EQ-'+i,result:'ok',performedAt:past,inspectionDue:future,inspector:'Marcos Vieira',notes:'Inspeção de rotina aprovada'});
  await call('equipment-plans','save',{id:'PRE-EQ-'+i,equipmentId:'EQ-'+i,name:'Inspeção de cabos e cilindros',metric:'hourmeter',interval:250});
  await call('service-team','save',{id:'OP-'+i,name:operators[i],role:'operator',qualification:'Operador Munck',qualificationExpiresAt:future});
  await call('customers','save',{id:'CLI-'+i,name:clients[i]});
  await call('preventive-plans','create',{id:'REV-'+i,assetId:v.assetId,name:i%2?'Inspeção hidráulica':'Troca de óleo e filtros',trigger:{metric:'odometer',interval:10000,baseline:km-(i===0?11000:4000)}});
  await call('documents','save',{id:'DOC-'+i,assetId:v.assetId,type:'licenciamento',number:'LIC-2026-'+(101+i),expiresAt:i===0?past:future});
  for(let j=0;j<9;j++){
   await call('fuelings','create',{id:'AB-'+i+'-'+j,assetId:v.assetId,liters:80+i*15+j*4,unitPriceMinor:615+j,odometer:km+j*170,occurredAt:dateAt(Math.floor(j/3)-2,Math.floor(j/3)===2?1:4+(j%3)*8,8+(j%3)),fullTank:j%3===0});
   await call('finance','addExpense',{id:'CUSTO-'+i+'-'+j,assetId:v.assetId,description:['Estacionamento','Pedágio','Lavagem','Peças de reposição','Seguro','Inspeção'][j%6],amountMinor:3500+i*1800+j*1100,category:'other',occurredAt:dateAt(Math.floor(j/3)-2,Math.floor(j/3)===2?1:4+(j%3)*8).slice(0,10)});
  }
  await call('finance','addExpense',{id:'DES-'+i,assetId:v.assetId,description:['Seguro mensal','Mangueiras hidráulicas','Lavagem técnica','Taxa de inspeção','Estacionamento'][i],amountMinor:85000+i*12500,category:'other',occurredAt:day});
  // Historical revenue is generated by the real lifecycle under a fixture-only clock.
  // No production backdating or direct SQLite writes. Keep the current order last.
  for(const month of [-2,-1])for(const j of [0,1]){
   const id='OS-'+(month===-2?'10':'11')+'-'+(i+1)+'-'+(j+1),scheduledAt=dateAt(month,5+j*10,10),scheduledEnd=dateAt(month,5+j*10,15),priceMinor=260000+i*42000+j*65000+(month===-1?35000:0);
   await withFixtureClock(dateAt(month,5+j*10,9),async()=>{await call('service-orders','create',{id,customerId:'CLI-'+i,assetId:v.assetId,equipmentId:'EQ-'+i,operatorId:'OP-'+i,description:['Içamento de estruturas metálicas','Descarga de equipamentos industriais'][j],address:sites[i],operator:operators[i],scheduledAt,scheduledEnd,priceMinor});await call('service-orders','authorize',{id});await call('service-orders','start',{id})});
   await withFixtureClock(dateAt(month,5+j*10,16),async()=>{await call('service-orders','complete',{id,workedHours:5,actualCostMinor:70000+i*12000+j*18000,dueDate:dateAt(month,20)});if(j===0)await call('receivables','settle',{id,amountMinor:priceMinor});else await call('receivables','settle',{id,amountMinor:Math.floor(priceMinor*.55)})});
  }
  await call('service-orders','create',{id:'SERV-'+i,customerId:'CLI-'+i,assetId:v.assetId,equipmentId:'EQ-'+i,operatorId:'OP-'+i,description:['Içamento de estrutura metálica','Movimentação de máquinas','Descarga de pré-moldados','Montagem de galpão','Transporte e içamento de gerador'][i],address:sites[i],operator:operators[i],scheduledAt:day+'T10:00:00Z',scheduledEnd:day+'T15:00:00Z',priceMinor:220000+i*35000});
  if(i<3){await call('service-orders','authorize',{id:'SERV-'+i});await call('service-orders','start',{id:'SERV-'+i});}
  if(i<2)await call('service-orders','complete',{id:'SERV-'+i,workedHours:5,actualCostMinor:65000+i*10000,dueDate:future+'T12:00:00Z'});
 }
 await call('work-orders','create',{id:'MAN-01',assetId:DEMO_VEHICLES[0].assetId,title:'Revisão preventiva do sistema hidráulico'});
 await call('work-orders','create',{id:'MAN-02',assetId:DEMO_VEHICLES[2].assetId,title:'Troca de filtro e inspeção de mangueiras'});
 await call('receivables','settle',{id:'SERV-0',amountMinor:90000});
 for(let i=0;i<5;i++)await call('inventory','receive',{sku:['FILTRO-HIDR','OLEO-HIDR','MANGUEIRA','ABRACADEIRA','KIT-VEDACAO'][i],quantity:12+i*3});
 const counts={};
 for(const screen of ['fleet','equipment','customers','service-team','preventive-plans','equipment-plans','fuelings','finance','service-orders','receivables','work-orders','documents'])counts[screen]=(await load(screen)).rows.length;
 assert.equal(counts.fleet,5);assert.equal(counts.fuelings,45);assert.ok(counts.finance>=90);assert.equal(counts['service-orders'],25);
 const months=[];for(const m of [-2,-1,0]){const from=dateAt(m,1).slice(0,10),to=m===0?day:new Date(Date.parse(dateAt(m+1,1))-86400000).toISOString().slice(0,10);const a=await call('analytics','query',{from,to});assert.ok(a.totals.revenueMinor>0&&a.totals.expenseMinor>0,'positive activity in '+from);months.push({from,to,...a.totals})}counts.months=months;
 await writeFile(join(out,'demo-counts.json'),JSON.stringify(counts,null,2));
 console.log('Populated canonical SQLite: '+JSON.stringify(counts));
 const send=async tick=>{for(const p of demoFrame(tick))await sendDemoPosition(links.get(gpsId.get(p.assetId)).identifier,p)};
 await send(0);await until(async()=> (await load('tracking')).rows.filter(x=>x.payload.position).length===5,'five real GPS fixes');
 const center=demoFrame(5)[0];await call('tracking','geofence',{assetId:DEMO_VEHICLES[0].assetId,name:'Obra Jardim Sul',latitude:center.latitude,longitude:center.longitude,radius:60});
 const initial=(await load('tracking')).rows.find(x=>x.payload.assetId===DEMO_VEHICLES[0].assetId).payload.position.longitude;
 let tick=1;const schedule=()=>{timer=setTimeout(()=>{inflight=send(tick++).then(schedule).catch(e=>{telemetryError=e})},2000)};schedule();
 browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const vertical=process.env.DEMO_FORMAT==='vertical',size=vertical?{width:900,height:1600}:{width:1440,height:900};
 context=await browser.newContext({viewport:size,deviceScaleFactor:1,locale:'pt-BR',timezoneId:'America/Sao_Paulo',recordVideo:{dir:out,size}});
 const methods=['describe','authState','bootstrap','login','validate','logout','load','action'];
 await context.exposeBinding('demoRpc',(_,method,input)=>{if(!methods.includes(method))throw Error('Unknown RPC');return host.backend[method](input)});
 await context.addInitScript(methods=>{window.artisys=Object.fromEntries(methods.map(m=>[m,p=>window.demoRpc(m,p)]));localStorage.setItem('artisys.frota.perfil','munck');localStorage.setItem('artisys.frota.sidebar.v1',JSON.stringify({compact:false,closed:[]}));},methods);
 const page=await context.newPage();
 page.setDefaultTimeout(30000);
 await page.goto('http://127.0.0.1:4173');
 await page.getByTestId('password').fill(password);
 await page.getByTestId('auth-submit').click();
 await page.getByTestId('profile-switch').selectOption('munck');
 if(vertical)await page.getByTestId('sidebar-toggle').click();
 const dismiss=page.getByRole('button',{name:'Dispensar guia'});if(await dismiss.isVisible())await dismiss.click();
 assert.equal(await page.getByTestId('nav-freights').count(),0);
 const nav=async(id,ms=2500)=>{await page.getByTestId('nav-'+id).click();await page.waitForTimeout(ms);console.log('Recorded '+id)};
 await nav('overview',5000);
 await page.getByTestId('action-maintenanceDue').getByRole('button',{name:'Ver planos',exact:true}).click();await page.waitForTimeout(3000);
 await nav('fleet',3500);
 await page.getByRole('button',{name:'Ver detalhes de MUNCK 01'}).click();
 const sheet=page.getByRole('region',{name:'Ficha do veículo'});await sheet.scrollIntoViewIfNeeded();await page.waitForTimeout(2500);await sheet.getByRole('tab',{name:'Revisões'}).click();await page.waitForTimeout(2500);await sheet.getByRole('tab',{name:'Financeiro'}).click();await page.waitForTimeout(2500);
 await nav('tracking',2000);
 await page.getByText('Servidor conectado',{exact:true}).waitFor();
 await page.getByRole('button',{name:'FKR4E21',exact:true}).waitFor();
 if(process.env.DEMO_PMTILES)await page.locator('input[accept=".pmtiles"]').setInputFiles(process.env.DEMO_PMTILES);
 await page.getByRole('button',{name:'Mapa em tela cheia'}).click();await page.waitForTimeout(11500);await page.getByRole('button',{name:'Sair da tela cheia'}).click();
 const latest=(await load('tracking')).rows.find(x=>x.payload.assetId===DEMO_VEHICLES[0].assetId).payload.position.longitude;
 assert.notEqual(latest,initial,'real GPS movement');
 await page.getByRole('button',{name:'FKR4E21',exact:true}).click();
 await page.getByLabel('Até',{exact:true}).fill(await page.evaluate(()=>{const d=new Date(Date.now()+60000);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}));
 await page.getByRole('button',{name:'Consultar trajeto'}).click();
 await page.getByRole('button',{name:'Reproduzir',exact:true}).waitFor();
 await page.getByRole('button',{name:'Reproduzir',exact:true}).click();await page.waitForTimeout(4500);
 await page.getByRole('heading',{name:'Alertas recentes de cercas (15 min)'}).scrollIntoViewIfNeeded();await page.waitForTimeout(2500);
 await nav('service-orders',4000);await nav('receivables',3500);await nav('equipment',2500);await nav('fuelings',3000);await nav('finance',3500);
 await nav('fleet-import',2500);
 await page.getByLabel('O que você vai importar').selectOption('expenses');
 await page.getByLabel('De qual caminhão é esta planilha?').selectOption(DEMO_VEHICLES[0].assetId);
 const csv='codigo;descricao;data;valor;vencimento;pagamento;forma\nIMP-251;Seguro mensal;'+day+';850,00;'+future+';;\nIMP-252;Manutenção hidráulica;'+day+';1250,00;'+future+';;';
 await page.locator('input[type=file]').setInputFiles({name:'despesas-munck-01.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await page.getByRole('button',{name:'Conferir linhas'}).click();
 await page.getByText('2 linha(s) apta(s)').waitFor();await page.waitForTimeout(4000);
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Importar válidos'}).click();
 await page.getByText('2 registro(s) importado(s)').waitFor();await page.waitForTimeout(3000);
 await nav('analytics',2500);await page.getByLabel('De',{exact:true}).fill(dateAt(-2,1).slice(0,10));await page.getByRole('button',{name:'Consultar período'}).click();await page.waitForTimeout(2500);await nav('reports',2500);await nav('overview',4000);
 if(telemetryError)throw telemetryError;
 const video=page.video();await context.close();context=null;
 await rename(await video.path(),join(out,'artisys-frota-munck.webm'));
 console.log('PASS: recorded real product + real Traccar GPS, isolated demo records, profile munck');
}finally{clearTimeout(timer);await inflight.catch(()=>{});clearTimeout(timer);await context?.close();await browser?.close();await host.close();await rm(dir,{recursive:true,force:true})}
