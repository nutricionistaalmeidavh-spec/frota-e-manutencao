import {createTrackingService} from './tracking.js';
import {createFleetImport} from './fleet-import.js';
import {createCommercialServices} from './commercial.js';
import{createFunctionalPresentation,createEntityRepository}from'../shared/core.mjs';import{createMaintenancePlan,maintenanceDueState,createMaintenanceWorkOrder,addMaintenanceItem,authorizeMaintenanceOrder,startMaintenanceOrder,completeMaintenanceOrder,cancelMaintenanceOrder}from'../shared/domain-maintenance.mjs';import{createFleetMaintenanceShellModel}from'./ui.js';import{createFleetRepositories}from'./catalog.js';import{fleetOperationalSummary,fleetDocumentState}from'./operations.js';import{createFleetExpense}from'./finance.js';import{createInventoryService}from'./inventory.js';import{createDocumentService}from'./documents.js';import{createSecurityService}from'./security.js';import{createTransportIntegration}from'./transportes/integration.mjs';import{createOperationalServices}from'./fleet-operations.js';const rows=r=>r.map(x=>x.payload),open=o=>!['completed','cancelled'].includes(o.status),required=(r,l)=>{if(!r)throw new Error(`${l} not found.`);return r};export function createFleetMaintenancePresentation({persistence,localRuntime=null,recovery=null,capabilities=[],trackingApi}={}){const fleet=createFleetRepositories(persistence),plans=createEntityRepository(persistence,{collection:'maintenance.plans'}),orders=createEntityRepository(persistence,{collection:'maintenance.work-orders'}),checklists=createEntityRepository(persistence,{collection:'fleet-maintenance.checklists'}),finance=createEntityRepository(persistence,{collection:'fleet-maintenance.finance'}),inventory=createInventoryService(persistence),documents=createDocumentService(persistence),security=createSecurityService(persistence),shell=createFleetMaintenanceShellModel({capabilities});const commercial=createCommercialServices({persistence,fleet});const transport=createTransportIntegration({persistence,fleet,finance});const operational=createOperationalServices({fleet,finance,orders,inventory,assertVehicle});async function mut(id,fn,input){const c=required(await orders.get(id),'Work order');if(input?.expectedVersion!=null&&Number(input.expectedVersion)!==c.version)throw new Error('A ordem de serviço mudou. Reabra antes de continuar.');return orders.save(fn(c.payload,input),{expectedVersion:c.version})}
const numeric=(value,label)=>{const n=Number(value);if(!Number.isFinite(n)||n<0)throw new TypeError(label+' deve ser zero ou positivo.');return n};
async function assertVehicle(assetId){const v=await fleet.vehicles.get(String(assetId??''));if(!v)throw new Error('Veículo não encontrado. Cadastre-o antes de continuar.');return v}
async function saveVehicle(input){const {expectedVersion,...changes}=input??{};const id=String(changes.assetId??'').trim(),existing=id?await fleet.vehicles.get(id):null;const plate=String(changes.plate??existing?.payload.plate??'').trim().toUpperCase();if(!id||!plate)throw new Error('Informe o código e a placa do veículo.');const odometer=numeric(changes.odometer??existing?.payload.odometer??0,'Quilometragem'),hourmeter=numeric(changes.hourmeter??existing?.payload.hourmeter??0,'Horímetro');if(existing&&(odometer<Number(existing.payload.odometer??0)||hourmeter<Number(existing.payload.hourmeter??0)))throw new Error('Leituras não podem diminuir. Use uma leitura igual ou superior à anterior.');const version=existing?.version??0;if(expectedVersion!=null&&Number(expectedVersion)!==version)throw new Error('Este veículo mudou desde que foi aberto. Atualize a lista antes de salvar.');if((await fleet.vehicles.list()).some(r=>r.id!==id&&r.payload.plate===plate))throw Error('Placa já cadastrada.');const next={...existing?.payload,...changes,assetId:id,plate,odometer,hourmeter,metadata:{...existing?.payload.metadata,...changes.metadata}};return fleet.vehicles.save(next,{expectedVersion:version})}
async function recordVehicleReading(input){const {assetId,expectedVersion,...changes}=input??{};const existing=await assertVehicle(assetId);const current=existing.payload;const odometer=numeric(changes.odometer??current.odometer,'Quilometragem'),hourmeter=numeric(changes.hourmeter??current.hourmeter,'Horímetro');if(odometer<current.odometer||hourmeter<current.hourmeter)throw new Error('Leituras não podem voltar no tempo. Confira os valores atuais.');if(expectedVersion!=null&&Number(expectedVersion)!==existing.version)throw new Error('Este veículo recebeu outra atualização. Reabra o registro antes de salvar.');const when=changes.recordedAt?new Date(changes.recordedAt):new Date();if(!Number.isFinite(when.getTime()))throw new Error('Data da leitura inválida.');return fleet.vehicles.save({...current,odometer,hourmeter,lastReadingAt:when.toISOString()},{expectedVersion:existing.version})}
async function savePlan(input,{create=false}={}){const {expectedVersion,...changes}=input??{};const id=String(changes.id??'').trim();const prior=id?await plans.get(id):null;if(create&&prior)throw new Error('Já existe um plano com esse código.');if(!create&&!prior)throw new Error('Plano não encontrado.');const version=prior?.version??0;if(expectedVersion!=null&&Number(expectedVersion)!==version)throw new Error('O plano foi alterado. Atualize antes de salvar.');await assertVehicle(changes.assetId??prior?.payload.assetId);if(create)return plans.save(createMaintenancePlan(changes),{expectedVersion:0});const current=prior.payload;const candidate={...current,...changes,trigger:{...current.trigger,...changes.trigger}};const checked=createMaintenancePlan(candidate);return plans.save({...current,...checked,currentReading:current.currentReading,lastReadingAt:current.lastReadingAt,lastCompletedAt:current.lastCompletedAt},{expectedVersion:version})}
async function createOrder(input){
 await assertVehicle(input?.assetId);
 if(input?.type==='preventive'){
  if(!input?.sourceRef)throw new Error('Escolha o plano preventivo para a OS.');
  const plan=required(await plans.get(input.sourceRef),'Preventive plan');
  if(plan.payload.assetId!==input.assetId)throw new Error('Plano preventivo não pertence a este veículo.');
 }
 return orders.save(createMaintenanceWorkOrder(input),{expectedVersion:0});
}
async function livePlanRecords(){
 const [v,all,orderRecords]=await Promise.all([fleet.vehicles.list(),plans.list(),orders.list()]);
 const vehicles=new Map(v.map(x=>[x.payload.assetId,x.payload]));
 return all.map(record=>{
  const p=record.payload,metric=p.trigger.metric;
  const completed=orderRecords.filter(x=>x.payload.status==='completed'&&x.payload.type==='preventive'&&x.payload.sourceRef===p.id&&x.payload.assetId===p.assetId)
   .sort((a,b)=>String(b.payload.completedAt).localeCompare(String(a.payload.completedAt)));
  const last=completed[0]?.payload;
  let baseline=p.trigger.baseline;
  if(last)baseline=metric==='calendar-days'?last.completedAt:Number(last.meterReading??baseline);
  const reading=metric==='calendar-days'?null:Number(vehicles.get(p.assetId)?.[metric]??baseline);
  const effective={...p,trigger:{...p.trigger,baseline},currentReading:metric==='calendar-days'?null:Math.max(reading,Number(baseline)),lastCompletedAt:last?.completedAt??p.lastCompletedAt};
  return {...record,due:maintenanceDueState(effective),lastCompletedAt:effective.lastCompletedAt};
 });
}
async function finishOrder(input){
 const current=required(await orders.get(input.id),'Work order');
 if(input.expectedVersion!=null&&Number(input.expectedVersion)!==current.version)throw new Error('A ordem de serviço mudou. Reabra antes de continuar.');
 if(current.payload.status!=='in-progress')throw new Error('Only in-progress work order can complete.');
 const v=await assertVehicle(current.payload.assetId);
 let meterReading=input.meterReading;
 if(current.payload.type==='preventive'&&current.payload.sourceRef){
  const plan=required(await plans.get(current.payload.sourceRef),'Preventive plan');
  if(plan.payload.assetId!==current.payload.assetId)throw new Error('Plano não pertence ao veículo da OS.');
  const metric=plan.payload.trigger.metric;
  if(metric!=='calendar-days'){
   const currentReading=Number(v.payload[metric]??0);
   meterReading=meterReading==null?currentReading:Number(meterReading);
   if(!Number.isFinite(meterReading)||meterReading<currentReading)throw new Error('Leitura de conclusão inferior à leitura canônica do veículo.');
  }
 }
 await operational.verifyParts(current.payload);
 const next=completeMaintenanceOrder(current.payload,{...input,meterReading});
 return orders.save(next,{expectedVersion:current.version});
}
async function allFinanceRecords(){return [...await operational.allFinanceRecords(),...await commercial.financeRecords()]}
async function reportRows(type){
 const [vehicles,entries,orderRecords,fuelRecords]=await Promise.all([fleet.vehicles.list(),allFinanceRecords(),orders.list(),fleet.fuelings.list()]);
 const v=rows(vehicles),e=rows(entries),os=rows(orderRecords),fuel=rows(fuelRecords);
 if(type==='vehicle-cost'||type==='operating-cost')return v.map(vehicle=>{
  const own=e.filter(x=>x.direction==='expense'&&((x.allocation?.kind==='vehicle'&&x.allocation.id===vehicle.assetId)||(x.allocation?.kind==='freight'&&x.metadata?.vehicleAssetId===vehicle.assetId)));
  const expenseMinor=own.reduce((sum,x)=>sum+x.amountMinor,0);
  const maintenanceMinor=own.filter(x=>x.metadata?.category==='maintenance').reduce((sum,x)=>sum+x.amountMinor,0);
  const fuelMinor=own.filter(x=>x.metadata?.category==='fuel').reduce((sum,x)=>sum+x.amountMinor,0);
  return {assetId:vehicle.assetId,odometer:vehicle.odometer??0,expenseMinor,costPerKmMinor:vehicle.odometer>0?Math.round(expenseMinor/vehicle.odometer):0,maintenanceMinor,fuelMinor,otherMinor:expenseMinor-maintenanceMinor-fuelMinor};
 });
 if(type==='vehicle-documents'){const records=await fleet.documents.list();return records.map(x=>({assetId:x.payload.assetId,documentType:x.payload.type,expiresAt:x.payload.expiresAt,state:fleetDocumentState(x.payload)}))}
 if(type==='maintenance-history')return os.map(x=>({id:x.id,assetId:x.assetId,title:x.title,type:x.type,status:x.status,totalCostMinor:x.totalCostMinor??0,completedAt:x.completedAt??null}));
 if(type==='fuel-consumption'){
  const ordered=[...fuel].sort((a,b)=>String(a.occurredAt).localeCompare(String(b.occurredAt)));
  const last=new Map();
  return ordered.map(x=>{const prior=last.get(x.assetId);const traveledKm=prior==null?null:Math.max(0,Number(x.odometer)-Number(prior));last.set(x.assetId,x.odometer);return {id:x.id,assetId:x.assetId,odometer:x.odometer,liters:x.liters,totalMinor:x.totalMinor,occurredAt:x.occurredAt,traveledKm,kmPerLiter:traveledKm==null?null:Number((traveledKm/x.liters).toFixed(2))}});
 }
 if(type==='commercial-margin')return (await commercial.receivables()).map(r=>{const p=r.payload;return {id:p.id,assetId:p.assetId,customerId:p.customerId,priceMinor:p.priceMinor,actualCostMinor:p.actualCostMinor,marginMinor:p.marginMinor,settledMinor:p.settledMinor,balanceMinor:p.balanceMinor}});
 if(type==='vehicle-profit')return v.map(vehicle=>{const own=e.filter(x=>x.allocation?.kind==='vehicle'&&x.allocation.id===vehicle.assetId||x.allocation?.kind==='freight'&&x.metadata?.vehicleAssetId===vehicle.assetId);const revenueMinor=own.filter(x=>x.direction==='income').reduce((a,x)=>a+x.amountMinor,0),expenseMinor=own.filter(x=>x.direction==='expense').reduce((a,x)=>a+x.amountMinor,0);return {assetId:vehicle.assetId,revenueMinor,expenseMinor,marginMinor:revenueMinor-expenseMinor}});
 if(type==='freight-margin')return transport.reportRows();
 throw new Error('Tipo de relatório desconhecido.');
}
const screens={overview:{kind:'dashboard',async load(){const[v,d,t,f,p,o,e]=await Promise.all([fleet.vehicles.list(),fleet.documents.list(),fleet.tires.list(),fleet.fuelings.list(),plans.list(),orders.list(),finance.list()]),fleetSummary=fleetOperationalSummary({documents:rows(d),tires:rows(t),fuelings:rows(f)}),pp=rows(p);const commercialReceivables=await commercial.receivables();return{cards:{...(await transport.dashboard()),commercialRevenueMinor:commercialReceivables.reduce((n,r)=>n+r.payload.priceMinor,0),commercialBalanceMinor:commercialReceivables.reduce((n,r)=>n+r.payload.balanceMinor,0),commercialMarginMinor:commercialReceivables.reduce((n,r)=>n+r.payload.marginMinor,0),vehicles:v.length,preventivePlans:p.length,maintenanceDue:(await livePlanRecords()).filter(x=>x.due.due).length,openWorkOrders:rows(o).filter(open).length,expiredDocuments:fleetSummary.expiredDocuments,expiringDocuments:fleetSummary.expiringDocuments,installedTires:fleetSummary.installedTires,fuelLiters:fleetSummary.fuelLiters,fuelCostMinor:fleetSummary.fuelCostMinor,expenseMinor:rows(await allFinanceRecords()).filter(x=>x.direction==='expense').reduce((s,x)=>s+x.amountMinor,0)},operational:fleetSummary}}},fleet:{kind:'table-form',load:async()=>({rows:await fleet.vehicles.list()}),actions:{save:saveVehicle,remove:async({id,expectedVersion})=>{const current=await assertVehicle(id);if(expectedVersion!=null&&Number(expectedVersion)!==current.version)throw new Error('Veículo atualizado em outra operação. Reabra a lista.');return fleet.vehicles.remove(id,{expectedVersion:current.version})}}},readings:{kind:'table-form',load:async()=>({rows:await fleet.vehicles.list()}),actions:{save:recordVehicleReading}},'preventive-plans':{kind:'table-form',async load(){return{rows:await livePlanRecords()}},actions:{create:i=>savePlan(i,{create:true}),save:i=>savePlan(i)}},'work-orders':{kind:'workflow',load:async()=>({rows:await orders.list()}),actions:{create:createOrder,addItem:({id,item,expectedVersion})=>mut(id,addMaintenanceItem,{...item,expectedVersion}),authorize:({id,...i})=>mut(id,authorizeMaintenanceOrder,i),start:({id,...i})=>mut(id,startMaintenanceOrder,i),complete:finishOrder,cancel:({id,...i})=>mut(id,cancelMaintenanceOrder,i)}},schedule:{kind:'calendar',async load(){const [r,j,f]=await Promise.all([orders.list(),commercial.screens['service-orders'].load(),transport.screens.freights.load()]);const items=[...r.filter(x=>open(x.payload)).map(x=>({...x,payload:{...x.payload,agendaType:'Manutenção',scheduledAt:x.payload.openedAt}})),...j.rows.filter(x=>open(x.payload)).map(x=>({...x,id:'service:'+x.id,payload:{...x.payload,id:'service:'+x.id,title:x.payload.description,agendaType:'Serviço externo'}})),...f.rows.filter(x=>open(x.payload)).map(x=>({...x,id:'freight:'+x.id,payload:{...x.payload,id:'freight:'+x.id,title:x.payload.cargoDescription,assetId:x.payload.vehicleAssetId,scheduledAt:x.payload.departedAt??x.payload.createdAt,agendaType:'Frete'}}))];return{rows:items.sort((a,b)=>String(a.payload.scheduledAt??'').localeCompare(String(b.payload.scheduledAt??'')))}}},inventory:{kind:'inventory',load:()=>operational.stockSnapshot(),actions:{receive:i=>operational.applyStock(i,'in'),consume:i=>operational.applyStock(i,'out'),reserve:({sku,quantity,...m})=>operational.reserveStock(sku,quantity,m),release:({sku,quantity,...m})=>inventory.release(sku,quantity,m)}},checklists:{kind:'table-form',load:async()=>({rows:await checklists.list()}),actions:{save:async input=>{const {expectedVersion,...changes}=input??{};const prior=changes.id?await checklists.get(changes.id):null;await assertVehicle(changes.assetId??prior?.payload.assetId);if(prior&&expectedVersion!=null&&Number(expectedVersion)!==prior.version)throw new Error('Checklist alterado em outra operação. Reabra o registro.');return checklists.save({...prior?.payload,...changes},{expectedVersion:prior?.version??0})}}},finance:{kind:'finance',load:async()=>({rows:await allFinanceRecords()}),actions:{addExpense:async i=>{await assertVehicle(i?.assetId);return finance.save(createFleetExpense(i),{expectedVersion:0})}}},reports:{kind:'reports',load:async()=>({definitions:documents.definitions,issued:await persistence.listRecords('issued-documents')}),actions:{csv:async({type})=>documents.buildCsv(type,await reportRows(type)),issue:async({type,id})=>{const csv=documents.buildCsv(type,await reportRows(type));return documents.issue({id:id??crypto.randomUUID(),type,format:'csv',content:csv.content,title:csv.title})}}},settings:{kind:'settings',load:async()=>({local:{mode:'local-first',networkRequired:false},backups:recovery?await recovery.listBackups():[]}),actions:{backup:(i={})=>recovery.createBackup(i),restore:({id,...o})=>recovery.restoreBackup(id,o)}}};const presentation=createFunctionalPresentation({shell,screens:{...screens,...transport.screens,...operational.screens,...commercial.screens,...createTrackingService({persistence,fleet,api:trackingApi}).screens,'fleet-import':createFleetImport({fleet,saveVehicle,orders})},services:{security,localRuntime,recovery}});
let writeQueue=Promise.resolve();
async function guard(screen,action,input){
 if(screen==='fleet'&&action==='remove'&&(await persistence.getRecord('tracking.links',String(input.id??'')))?.payload.active)throw Error('Revogue o dispositivo GPS antes de remover o veículo.');
 let assetId=null;
 if(screen==='work-orders'&&action==='start')assetId=(await orders.get(input.id))?.payload.assetId;
 if(screen==='service-orders'&&action==='start')assetId=(await persistence.getRecord('commercial.service-orders',input.id))?.payload.assetId;
 if(screen==='freights'&&action==='dispatch')assetId=input.vehicleAssetId;
 if(!assetId)return;
 const [maintenance,services,freights]=await Promise.all([orders.list(),persistence.listRecords('commercial.service-orders'),persistence.listRecords('freight.orders')]);
 const occupied=maintenance.some(r=>r.payload.assetId===assetId&&r.payload.status==='in-progress'&&!(screen==='work-orders'&&r.id===input.id))||services.some(r=>r.payload.assetId===assetId&&r.payload.status==='in-progress'&&!(screen==='service-orders'&&r.id===input.id))||freights.some(r=>r.payload.vehicleAssetId===assetId&&r.payload.status==='in-transit'&&!(screen==='freights'&&r.id===input.id));
 if(occupied)throw Error('Veículo indisponível: ocupado em manutenção, serviço externo ou outra viagem.');
}
return Object.freeze({...presentation,action(screen,action,input,context){
 const operation=writeQueue.then(async()=>{await guard(screen,action,input??{});return presentation.action(screen,action,input,context)});
 writeQueue=operation.catch(()=>{});return operation;
}})}
