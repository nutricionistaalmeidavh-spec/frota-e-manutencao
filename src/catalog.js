import {localMidnight} from './analytics.js';
import{createEntityRepository}from'../shared/core.mjs';const text=(v,l)=>{if(typeof v!=='string'||!v.trim())throw new TypeError(`${l} is required.`);return v.trim()},day=(v,l)=>{if(!Number.isFinite(Date.parse(v)))throw new TypeError(`${l} must be a valid date.`);return new Date(/^\d{4}-\d{2}-\d{2}$/.test(v)?localMidnight(v):v).toISOString()},money=(v,l)=>{if(!Number.isSafeInteger(v)||v<=0)throw new TypeError(`${l} must be positive minor units.`);return v};export function createFleetDriver({partyId,licenseNumber,licenseCategory,licenseExpiresAt,status='active'}={}){return Object.freeze({partyId:text(partyId,'Driver party id'),licenseNumber:text(licenseNumber,'License number'),licenseCategory:text(licenseCategory,'License category'),licenseExpiresAt:day(licenseExpiresAt,'License expiry'),status})}export function createFleetSupplier({partyId,name='',categories=[]}={}){return Object.freeze({partyId:text(partyId,'Supplier party id'),name:String(name).trim(),categories:Object.freeze([...new Set(categories.map(v=>text(v,'Supplier category')))])})}export function createFleetTire({id,serialNumber,assetId=null,position=null,status='stock',installedAt=null,odometerAtInstall=null}={}){return Object.freeze({id:text(id,'Tire id'),serialNumber:text(serialNumber,'Tire serial'),assetId,position,status,installedAt,odometerAtInstall})}export function createFleetDocument({id,assetId,type,number,expiresAt}={}){return Object.freeze({id:text(id,'Document id'),assetId:text(assetId,'Asset id'),type:text(type,'Document type'),number:text(number,'Document number'),expiresAt:day(expiresAt,'Document expiry')})}export function createFleetFueling({id,assetId,liters,unitPriceMinor,odometer,occurredAt,supplierPartyId=null,driverPartyId=null,fuelType='diesel',fullTank=false,receiptRef=null,historical=false,originalTotalMinor=null}={}){
 if(!Number.isFinite(liters)||liters<=0)throw new TypeError('Litros devem ser positivos.');
 if(!(historical&&odometer===null)&&(!Number.isFinite(odometer)||odometer<0))throw new TypeError('Quilometragem inválida.');
 const price=historical?Number(unitPriceMinor):money(unitPriceMinor,'Unit price');if(!Number.isFinite(price)||price<=0)throw Error('Preço inválido.');const totalMinor=historical&&originalTotalMinor!=null?originalTotalMinor:Math.round(liters*price);
 if(!Number.isSafeInteger(totalMinor)||totalMinor<=0)throw new TypeError('Total inválido.');
 if(!['diesel','diesel-s10','gasoline','ethanol','other'].includes(fuelType))throw new TypeError('Combustível inválido.');
 return Object.freeze({id:text(id,'Fueling id'),assetId:text(assetId,'Asset id'),liters,unitPriceMinor:price,odometer,...(historical?{historical:true}:{}),occurredAt:day(occurredAt,'Fueling date'),supplierPartyId,driverPartyId,fuelType,fullTank:fullTank===true||fullTank==='yes',receiptRef:typeof receiptRef==='string'?receiptRef.trim():null,totalMinor});
}
// Fueling records are immutable measurement facts. Project the largest reading
// without a second write (which could fail or duplicate the fact).
export function createFleetRepositories(p){
 const rawVehicles=createEntityRepository(p,{collection:'fleet.vehicles',idOf:v=>v.assetId});
 const fuelings=createEntityRepository(p,{collection:'fleet.fuelings'});
 const project=(record,meters)=>record?{...record,payload:{...record.payload,
  odometer:Math.max(Number(record.payload.odometer??0),meters?.odometer??0),
  hourmeter:Math.max(Number(record.payload.hourmeter??0),meters?.hourmeter??0)}}:record;
 async function meterMax(){
  const max=new Map();
  const add=(id,metric,value)=>{
   if(!id||!['odometer','hourmeter'].includes(metric)||!Number.isFinite(value)||value<0)return;
   const row=max.get(id)??{};
   row[metric]=Math.max(row[metric]??0,value);max.set(id,row);
  };
  const [fuel,freights,orders,plans]=await Promise.all([fuelings.list(),p.listRecords('freight.orders'),p.listRecords('maintenance.work-orders'),p.listRecords('maintenance.plans')]);
  const planById=new Map(plans.map(r=>[r.id,r.payload]));
  for(const {payload:f} of fuel)add(f.assetId,'odometer',f.odometer);
  for(const {payload:t} of freights){
   if(t.departedAt)add(t.vehicleAssetId,'odometer',t.odometerStart);
   if(t.status==='completed')add(t.vehicleAssetId,'odometer',t.odometerEnd);
  }
  for(const {payload:o} of orders){
   if(o.status!=='completed'||o.type!=='preventive')continue;
   const plan=planById.get(o.sourceRef);
   if(o.meterMetric)add(o.assetId,o.meterMetric,o.meterReading);
   else if(plan?.assetId===o.assetId)add(o.assetId,plan.trigger?.metric,o.meterReading);
  }
  return max;
 }
 const vehicles=Object.freeze({...rawVehicles,
  async get(id,o){const record=await rawVehicles.get(id,o);return record?project(record,(await meterMax()).get(id)):record;},
  async list(o){const [records,max]=await Promise.all([rawVehicles.list(o),meterMax()]);return records.map(r=>project(r,max.get(r.payload.assetId)));}
 });
 return Object.freeze({vehicles,drivers:createEntityRepository(p,{collection:'fleet.drivers',idOf:v=>v.partyId}),suppliers:createEntityRepository(p,{collection:'fleet.suppliers',idOf:v=>v.partyId}),tires:createEntityRepository(p,{collection:'fleet.tires'}),documents:createEntityRepository(p,{collection:'fleet.documents'}),fuelings});
}
