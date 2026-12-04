import {createEntityRepository} from '../shared/core.mjs';
const str=(x,label)=>{if(typeof x!=='string'||!x.trim())throw Error('Informe '+label+'.');return x.trim()};
const num=(x,label)=>{if(x==null||x===''||!Number.isFinite(Number(x))||Number(x)<0)throw Error('Valor inválido: '+label+'.');return Number(x)};
const cents=(x,label)=>{const n=num(x,label);if(!Number.isSafeInteger(n))throw Error('Valor monetário inválido.');return n};
const iso=(x,label)=>{if(typeof x!=='string'||!Number.isFinite(Date.parse(x)))throw Error('Data inválida: '+label+'.');return new Date(x).toISOString()};
const must=(x,label)=>{if(!x)throw Error(label+' não encontrado.');return x};
const status=(p,...allowed)=>{if(!allowed.includes(p.status))throw Error('Etapa não permitida para esta ordem.')};
const version=(r,v)=>{if(v!=null&&Number(v)!==(r?.version??0))throw Error('Registro atualizado. Reabra antes de salvar.')};
const optional=x=>typeof x==='string'?x.trim():'';
export function createCommercialServices({persistence,fleet}){
 const customers=createEntityRepository(persistence,{collection:'commercial.customers'});
 const equipment=createEntityRepository(persistence,{collection:'fleet.equipment'});
 const jobs=createEntityRepository(persistence,{collection:'commercial.service-orders'});
 let tail=Promise.resolve();
 const serial=fn=>{const next=tail.then(fn);tail=next.catch(()=>{});return next};
 async function save(repo,i,make){
  const id=str(i.id,'código'), prior=await repo.get(id);version(prior,i.expectedVersion);
  return repo.save(await make({...prior?.payload,...i,id}),{expectedVersion:prior?.version??0});
 }
 async function mutate(i,fn){
  const r=must(await jobs.get(str(i.id,'ordem')),'Ordem comercial');
  version(r,i.expectedVersion);return jobs.save(await fn(r.payload),{expectedVersion:r.version});
 }
 function totals(p){
  const settledMinor=(p.settlements??[]).reduce((n,s)=>n+s.amountMinor,0);
  return {amountMinor:p.priceMinor,settledMinor,balanceMinor:p.priceMinor-settledMinor,marginMinor:p.priceMinor-p.actualCostMinor};
 }
 async function receivables(){
  return (await jobs.list()).filter(r=>r.payload.status==='completed').map(r=>({...r,payload:{...r.payload,...totals(r.payload)}}));
 }
 const screens={
  customers:{kind:'table-form',load:async()=>({rows:await customers.list()}),actions:{save:i=>save(customers,i,p=>({id:p.id,name:str(p.name,'nome'),taxId:optional(p.taxId),phone:optional(p.phone),email:optional(p.email),address:optional(p.address)}))}},
  equipment:{kind:'table-form',load:async()=>({rows:await equipment.list()}),actions:{save:i=>save(equipment,i,async p=>{
   await must(await fleet.vehicles.get(str(p.assetId,'veículo')),'Veículo');
   const prev=await equipment.get(p.id),hourmeter=num(p.hourmeter??0,'horímetro');
   if(prev&&hourmeter<prev.payload.hourmeter)throw Error('Horímetro não pode diminuir.');
   if(prev&&prev.payload.assetId!==p.assetId)throw Error('Não altere o veículo de um equipamento existente.');
   return {id:p.id,assetId:p.assetId,name:str(p.name,'equipamento'),serialNumber:str(p.serialNumber,'série'),manufacturer:optional(p.manufacturer),model:optional(p.model),capacityKg:num(p.capacityKg??0,'capacidade'),reachM:num(p.reachM??0,'alcance'),hourmeter,inspectionDue:p.inspectionDue?iso(p.inspectionDue,'inspeção'):null,notes:optional(p.notes)};
  })}},
  'service-orders':{kind:'table-form',load:async()=>({rows:await jobs.list()}),actions:{
   create:i=>serial(async()=>{
    const id=str(i.id,'OS'),customerId=str(i.customerId,'cliente'),assetId=str(i.assetId,'veículo');
    await must(await customers.get(customerId),'Cliente');await must(await fleet.vehicles.get(assetId),'Veículo');
    const equipmentId=optional(i.equipmentId);
    if(equipmentId&&must(await equipment.get(equipmentId),'Equipamento').payload.assetId!==assetId)throw Error('Equipamento não pertence ao veículo.');
    const scheduledAt=iso(i.scheduledAt,'agendamento'),scheduledEnd=i.scheduledEnd?iso(i.scheduledEnd,'fim'):null;
    if(scheduledEnd&&scheduledEnd<=scheduledAt)throw Error('Fim deve ser posterior ao início.');
    const priceMinor=cents(i.priceMinor,'preço');if(priceMinor<=0)throw Error('Preço deve ser positivo.');
    return jobs.save({id,customerId,assetId,equipmentId,description:str(i.description,'serviço'),address:str(i.address,'endereço'),operator:str(i.operator,'operador'),helpers:optional(i.helpers),scheduledAt,scheduledEnd,priceMinor,status:'draft',createdAt:new Date().toISOString(),settlements:[]},{expectedVersion:0});
   }),
   authorize:i=>serial(()=>mutate(i,async p=>{
    status(p,'draft');
    const active=(await jobs.list()).map(r=>r.payload).filter(x=>x.id!==p.id&&['authorized','in-progress'].includes(x.status));
    const end=x=>x.scheduledEnd??new Date(Date.parse(x.scheduledAt)+86400000).toISOString();
    if(active.some(x=>(x.assetId===p.assetId||x.operator.toLowerCase()===p.operator.toLowerCase())&&x.scheduledAt<end(p)&&p.scheduledAt<end(x)))throw Error('Veículo ou operador reservado no intervalo.');
    return {...p,status:'authorized',authorizedAt:new Date().toISOString()};
   })),
   start:i=>serial(()=>mutate(i,async p=>{
    status(p,'authorized');await must(await fleet.vehicles.get(p.assetId),'Veículo');
    if((await jobs.list()).some(r=>r.payload.id!==p.id&&r.payload.status==='in-progress'&&(r.payload.assetId===p.assetId||r.payload.operator.toLowerCase()===p.operator.toLowerCase())))throw Error('Veículo ou operador em atendimento.');
    return {...p,status:'in-progress',startedAt:new Date().toISOString()};
   })),
   complete:i=>serial(()=>mutate(i,p=>{
    status(p,'in-progress');const workedHours=num(i.workedHours,'horas trabalhadas');
    if(workedHours<=0)throw Error('Horas devem ser positivas.');
    return {...p,status:'completed',completedAt:new Date().toISOString(),workedHours,actualCostMinor:cents(i.actualCostMinor,'custo direto'),dueDate:iso(i.dueDate,'vencimento'),executionNotes:optional(i.executionNotes),proofRef:optional(i.proofRef)};
   })),
   cancel:i=>serial(()=>mutate(i,p=>{status(p,'draft','authorized','in-progress');return {...p,status:'cancelled',cancelReason:str(i.reason,'motivo'),cancelledAt:new Date().toISOString()}}))
  }},
  receivables:{kind:'table-form',load:async()=>({rows:await receivables()}),actions:{settle:i=>serial(()=>mutate(i,p=>{
   status(p,'completed');const amountMinor=cents(i.amountMinor,'recebimento');
   if(amountMinor<=0||amountMinor>totals(p).balanceMinor)throw Error('Valor excede o saldo ou é inválido.');
   return {...p,settlements:[...(p.settlements??[]),{id:crypto.randomUUID(),amountMinor,receivedAt:new Date().toISOString()}]};
  }))}}
 };
 return Object.freeze({screens,receivables});
}
