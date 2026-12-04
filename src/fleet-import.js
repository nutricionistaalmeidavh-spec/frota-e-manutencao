// No external service or dependency. CSV exported from spreadsheets, UTF-8.
export function parseFleetCsv(input){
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
 const header=rows.shift()?.map(x=>x.trim().toLowerCase())??[];
 const keys=['codigo','placa','km','horimetro'];
 if(keys.some(k=>!header.includes(k))||new Set(header).size!==header.length)throw Error('Cabeçalho obrigatório: codigo;placa;km;horimetro.');
 if(rows.length>1000)throw Error('Limite de 1000 linhas por lote.');
 const val=(row,k)=>String(row[header.indexOf(k)]??'').trim();
 return rows.map((row,i)=>{
  const km=val(row,'km'),hours=val(row,'horimetro');
  return {line:i+2,assetId:val(row,'codigo'),plate:val(row,'placa').toUpperCase(),odometer:km?Number(km.replace(',','.')):NaN,hourmeter:hours?Number(hours.replace(',','.')):NaN,malformed:row.length!==header.length};
 });
}
export async function previewFleetCsv(csv,existing=[]){
 const codes=new Set(existing.map(x=>x.assetId)),plates=new Set(existing.map(x=>x.plate?.toUpperCase()));
 return parseFleetCsv(csv).map(r=>{
  let status='ready',reason='';
  if(r.malformed||!r.assetId||!r.plate||!Number.isFinite(r.odometer)||r.odometer<0||!Number.isFinite(r.hourmeter)||r.hourmeter<0){status='invalid';reason='Confira código, placa, km e horímetro.'}
  else if(codes.has(r.assetId)||plates.has(r.plate)){status='duplicate';reason='Código ou placa já existente no cadastro ou lote.'}
  if(status==='ready'){codes.add(r.assetId);plates.add(r.plate)}
  return {...r,status,reason};
 });
}
export function createFleetImport({fleet,saveVehicle}){
 const preview=async({csv})=>({rows:await previewFleetCsv(csv,(await fleet.vehicles.list()).map(x=>x.payload))});
 return {kind:'table-form',load:async()=>({rows:[]}),actions:{preview,apply:async input=>{
  const {rows}=await preview(input);const results=[];
  for(const r of rows){
   if(r.status!=='ready'){results.push(r);continue}
   try{await saveVehicle({assetId:r.assetId,plate:r.plate,odometer:r.odometer,hourmeter:r.hourmeter,expectedVersion:0});results.push({...r,status:'imported'})}
   catch(e){results.push({...r,status:'error',reason:e.message})}
  }
  return {rows:results,imported:results.filter(x=>x.status==='imported').length};
 }}};
}
