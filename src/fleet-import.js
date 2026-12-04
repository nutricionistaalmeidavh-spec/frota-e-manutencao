// No external service or dependency. CSV exported from spreadsheets, UTF-8.
import {createFleetFueling} from './catalog.js';
import {createMaintenanceWorkOrder,addMaintenanceItem,authorizeMaintenanceOrder,startMaintenanceOrder,completeMaintenanceOrder} from '../shared/domain-maintenance.mjs';
export function readCsvRows(input){
 if(typeof input!=='string'||input.length>100000)throw Error('CSV inválido ou acima de 100 mil caracteres.');
 const text=input.replace(/^\uFEFF/,'').trim();
 const delimiter=text.split(/\r?\n/,1)[0].includes(';')?';':',';
 const rows=[];let row=[],field='',quoted=false,closed=false;
 const flush=()=>{row.push(field);field='';closed=false};
 const end=()=>{flush();if(row.some(x=>x.trim()))rows.push(row);row=[]};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else{quoted=false;closed=true}}else field+=c;continue}
  if(c===delimiter){flush();continue}
  if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;end();continue}
  if(closed)throw Error('CSV: conteúdo após aspas.');
  if(c==='"'){if(field)throw Error('CSV: aspas inválidas.');quoted=true;continue}
  field+=c;
 }
 if(quoted)throw Error('CSV: aspas não fechadas.');end();
 if(rows.length>1001)throw Error('Limite de 1000 linhas por lote.');return rows;
}
const key=x=>String(x??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
function mappedRows(csv,keys,mapping={}){
 const rows=readCsvRows(csv),header=(rows.shift()??[]).map(key);
 if(new Set(header).size!==header.length||keys.some(k=>!header.includes(key(mapping[k]??k))))throw Error('Cabeçalho obrigatório: '+keys.join(';')+'.');
 return rows.map((r,i)=>({line:i+2,malformed:r.length!==header.length,...Object.fromEntries(keys.map(k=>[k,String(r[header.indexOf(key(mapping[k]??k))]??'').trim()]))}));
}
export function parseFleetCsv(input,mapping={}){
 const rows=mappedRows(input,['codigo','placa','km','horimetro'],mapping);return rows.map(r=>({line:r.line,assetId:r.codigo,plate:r.placa.toUpperCase(),odometer:r.km?Number(r.km.replace(',','.')):NaN,hourmeter:r.horimetro?Number(r.horimetro.replace(',','.')):NaN,malformed:r.malformed}));
}
export async function previewFleetCsv(csv,existing=[],mapping={}){
 const codes=new Set(existing.map(x=>x.assetId)),plates=new Set(existing.map(x=>x.plate?.toUpperCase()));
 return parseFleetCsv(csv,mapping).map(r=>{
  let status='ready',reason='';
  if(r.malformed||!r.assetId||!r.plate||!Number.isFinite(r.odometer)||r.odometer<0||!Number.isFinite(r.hourmeter)||r.hourmeter<0){status='invalid';reason='Confira código, placa, km e horímetro.'}
  else if(codes.has(r.assetId)||plates.has(r.plate)){status='duplicate';reason='Código ou placa já existente no cadastro ou lote.'}
  if(status==='ready'){codes.add(r.assetId);plates.add(r.plate)}
  return {...r,status,reason};
 });
}
const number=(s,label)=>{if(s===''||!Number.isFinite(Number(s.replace(',','.')))||Number(s.replace(',','.'))<0)throw Error('Valor inválido: '+label);return Number(s.replace(',','.'))};
const date=s=>{let v=s;if(/^\d{2}\/\d{2}\/\d{4}$/.test(s)){const [d,m,y]=s.split('/');v=y+'-'+m+'-'+d}if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('Use data DD/MM/AAAA ou AAAA-MM-DD.');const d=new Date(v+'T12:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)throw Error('Data inválida.');return d.toISOString()};
export function createFleetImport({fleet,saveVehicle,orders}){
 let tail=Promise.resolve();
 const serialize=fn=>{const next=tail.then(fn);tail=next.catch(()=>{});return next};
 const preview=async({csv,kind='fleet',mapping={}})=>{
  const vehicles=(await fleet.vehicles.list()).map(x=>x.payload);
  if(kind==='fleet')return {rows:await previewFleetCsv(csv,vehicles,mapping)};
  if(!['fuelings','maintenance'].includes(kind))throw Error('Tipo de importação inválido.');
  const repo=kind==='fuelings'?fleet.fuelings:orders,ids=new Set((await repo.list()).map(r=>r.id)),assets=new Set(vehicles.map(v=>v.assetId));
  const keys=kind==='fuelings'?['codigo','veiculo','litros','preco','km','data']:['codigo','veiculo','servico','data','custo','km'];
  const rows=mappedRows(csv,keys,mapping).map(r=>{
   const id=r.codigo,assetId=r.veiculo,base={line:r.line,id,assetId,plate:vehicles.find(v=>v.assetId===assetId)?.plate??''};
   if(r.malformed||!id||!assets.has(assetId))return {...base,status:'invalid',reason:'Código ou veículo inválido.'};
   if(ids.has(id))return {...base,status:'duplicate',reason:'Registro já cadastrado.'};
   try{
    const when=date(r.data),km=number(r.km,'KM');let payload;
    if(kind==='fuelings')payload=createFleetFueling({id,assetId,liters:number(r.litros,'litros'),unitPriceMinor:Math.round(number(r.preco,'preço')*100),odometer:km,occurredAt:when});
    else {
     let o=createMaintenanceWorkOrder({id,assetId,title:r.servico,openedAt:when});
     o=addMaintenanceItem(o,{id:id+':historical',type:'service',description:r.servico,quantity:1,unitCostMinor:Math.round(number(r.custo,'custo')*100)});
     o=authorizeMaintenanceOrder(o,{authorizedByPartyId:'historical-import',authorizedAt:when});o=startMaintenanceOrder(o,{technicianPartyId:'historical-import',startedAt:when});payload=completeMaintenanceOrder(o,{completedAt:when,meterReading:km,notes:'Registro histórico importado; não movimenta estoque.'});
    }
    ids.add(id);return {...base,payload,status:'ready',reason:''};
   }catch(e){return {...base,status:'invalid',reason:e.message}}
  });return {rows};
 };
 return {kind:'table-form',load:async()=>({rows:[]}),actions:{preview,apply:input=>serialize(async()=>{
  const {rows}=await preview(input),results=[];
  for(const r of rows){
   if(r.status!=='ready'){results.push(r);continue}
   try{
    if(input.kind==='fuelings'||input.kind==='maintenance')await (input.kind==='fuelings'?fleet.fuelings:orders).save(r.payload,{expectedVersion:0});
    else await saveVehicle({assetId:r.assetId,plate:r.plate,odometer:r.odometer,hourmeter:r.hourmeter,expectedVersion:0});
    results.push({...r,status:'imported'});
   }catch(e){results.push({...r,status:'error',reason:e.message})}
  }return {rows:results,imported:results.filter(x=>x.status==='imported').length};
 })}};
}
