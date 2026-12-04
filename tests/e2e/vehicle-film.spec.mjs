import {test,expect} from '@playwright/test';
import {readFile,writeFile,mkdir,mkdtemp,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createStandaloneHost} from '../../runtime/host.mjs';
import {createTraccarClient} from '../../runtime/traccar-client.mjs';
import {sendDemoPosition,demoFrame} from '../../tooling/tracking-demo.mjs';
test.use({viewport:{width:1440,height:900},video:'off',actionTimeout:8000,navigationTimeout:15000});
const vehicles=[
 {id:'MUNCK-01',plate:'RTA4C21',make:'Scania',model:'G Nextgen',year:'2021',km:'86420',hours:'2840',value:'468000',file:'https://upload.wikimedia.org/wikipedia/commons/0/0a/Scania_G_Nextgen_crane_truck_in_Sweden.jpg',credit:'DKjellby (CC0 1.0)',source:'https://commons.wikimedia.org/wiki/File:Scania_G_Nextgen_crane_truck_in_Sweden.jpg'},
 {id:'MUNCK-02',plate:'GHD7B63',make:'Mercedes-Benz',model:'Atego',year:'2004',km:'174560',hours:'5740',value:'295000',file:'https://upload.wikimedia.org/wikipedia/commons/e/e4/Mercedes-Benz_Atego_%28P1032721%29.jpg',credit:'Matti Blume (CC BY-SA 4.0)',source:'https://commons.wikimedia.org/wiki/File:Mercedes-Benz_Atego_(P1032721).jpg'},
 {id:'MUNCK-03',plate:'FTR9D84',make:'Mercedes-Benz',model:'Arocs 2646',year:'2024',km:'38410',hours:'1420',value:'628000',file:'https://upload.wikimedia.org/wikipedia/commons/5/53/MB_Arocs_2646_Kipper_mit_Ladekran_%28Berlin%2C_2026%29.jpg',credit:'JoachimKohler-HB (CC BY-SA 4.0)',source:'https://commons.wikimedia.org/wiki/File:MB_Arocs_2646_Kipper_mit_Ladekran_(Berlin,_2026).jpg'}
];
const statePath='qa-artifacts/vehicle-film/state.json';
test.describe.configure({mode:'serial'});
let host,dir,api,gpsTimer,gpsError,auth,links=[],tick=0;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<45;i++){try{const value=await fn();if(value)return value;}catch{}await wait(1000);}throw Error('Timeout: '+label);}
async function attachBackend(context){
 await context.exposeBinding('filmRpc',(_source,method,params)=>host.backend[method](params));
 await context.addInitScript(()=>{globalThis.artisys=Object.fromEntries(['describe','authState','bootstrap','login','validate','logout','load','action'].map(m=>[m,p=>globalThis.filmRpc(m,p)]));});
}
test.beforeAll(async()=>{
 if(process.env.FROTA_FILM!=='1')return;
 test.setTimeout(120000);
 const base='http://127.0.0.1:8082/api';
 await until(async()=>(await fetch(base+'/server',{signal:AbortSignal.timeout(3000)})).ok,'Traccar local');
 const email='film-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const user=await fetch(base+'/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Gravação isolada',email,password})});
 expect(user.ok).toBeTruthy();
 const session=await fetch(base+'/session',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email,password})});
 expect(session.ok).toBeTruthy();
 const cookie=session.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
 const tokenResponse=await fetch(base+'/session/token',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({expiration:new Date(Date.now()+86400000).toISOString()})});
 expect(tokenResponse.ok).toBeTruthy();
 const token=await tokenResponse.text();
 api=createTraccarClient({getConfig:async()=>({token,apiUrl:base,publicUrl:'https://gps.example.invalid'})});
 expect((await api.status()).online).toBeTruthy();expect(await api.devices()).toHaveLength(0);
 dir=await mkdtemp(join(tmpdir(),'frota-film-'));
 host=await createStandaloneHost({dataDir:dir,trackingApi:api});
 await host.backend.bootstrap({username:'gestor',password:'frota-qa-film-2026'});
 const login=await host.backend.login({username:'gestor',password:'frota-qa-film-2026'});
 auth={sessionId:login.session.id,token:login.token};
 console.log('[GPS] servidor real conectado');
});
test.afterAll(async()=>{clearInterval(gpsTimer);await host?.close();if(dir)await rm(dir,{recursive:true,force:true});});
async function startGPS(){
 const call=(action,input)=>host.backend.action({screenId:'tracking',action,input,auth});
 for(const v of vehicles)links.push(await call('link',{assetId:v.id}));
 const send=async(n,now)=>{const frame=demoFrame(n,now);for(let i=0;i<links.length;i++){const p=frame[i];if(p)await sendDemoPosition(links[i].identifier,p);}};
 const now=Date.now();
 for(let n=0;n<12;n++){await send(n,Date.now());await wait(2100);}
 await until(async()=>{const d=await host.backend.load({screenId:'tracking',auth});return d.rows.length===3&&d.rows.every(r=>r.payload.position)&&d.rows.filter(r=>r.payload.state==='moving').length===2&&d.rows.filter(r=>r.payload.state==='stopped').length===1;},'três dispositivos com GPS real');
 const historic=await until(async()=>{const h=await call('history',{assetId:vehicles[0].id,from:new Date(now-60000).toISOString(),to:new Date(Date.now()+1000).toISOString()});return h.points.length>3?h:null;},'histórico real com pelo menos quatro posições');
 expect(historic.points.length).toBeGreaterThan(3);
 console.log('[GPS] três dispositivos, histórico persistido:',historic.points.length);
 const point=demoFrame(15)[0];
 await call('geofence',{assetId:vehicles[0].id,name:'Obra Vale Verde',latitude:point.latitude,longitude:point.longitude,radius:70});
 tick=12;let inflight=false;
 gpsTimer=setInterval(async()=>{if(inflight)return;inflight=true;try{await send(tick++,Date.now());}catch(e){gpsError=e;console.error('[GPS]',e.message);}finally{inflight=false;}},2200);
}

test('preparar banco da frota',async({page})=>{
 test.skip(process.env.FROTA_FILM!=='1','Gravação comercial opcional, sem rede no produto');
 test.setTimeout(240000);
 await mkdir('qa-artifacts/vehicle-film',{recursive:true});
 const pause=ms=>page.waitForTimeout(ms);
 await attachBackend(page.context());
 await page.goto('/');
 await page.getByTestId('username').fill('gestor');
 await page.getByTestId('password').fill('frota-qa-film-2026');
 await page.getByTestId('auth-submit').click();
 await page.getByTestId('nav-settings').click();
 await page.getByLabel('Nome da empresa').fill('Horizonte Içamentos e Transportes');
 await page.getByRole('button',{name:'Salvar identidade'}).click();
 await expect(page.getByText('Identidade salva.',{exact:true})).toBeVisible();
 for(const v of vehicles){
  console.log('[preparar] veículo '+v.id);
  await page.getByTestId('nav-fleet').click();
  await page.getByRole('button',{name:'Novo veículo',exact:true}).click();
  const dialog=page.getByRole('dialog');
  for(const [key,value] of Object.entries({assetId:v.id,plate:v.plate,manufacturer:v.make,model:v.model,year:v.year,odometer:v.km,hourmeter:v.hours}))await dialog.getByTestId('field-'+key).fill(value);
  await dialog.getByRole('button',{name:'Cadastrar veículo',exact:true}).click();
  await page.getByRole('button',{name:'Ver detalhes de '+v.id}).click();
  const ficha=page.getByRole('region',{name:'Ficha do veículo'});
  await ficha.getByText('Fotos do veículo (0)',{exact:true}).click();
  await ficha.getByLabel('Adicionar foto real').setInputFiles({name:v.id+'.jpg',mimeType:'image/jpeg',buffer:await readFile('qa-artifacts/film-photos/'+v.id+'.jpg')});
  await expect(ficha.getByRole('img',{name:'Foto de '+v.plate})).toBeVisible({timeout:15000});
  await ficha.getByRole('tab',{name:'Patrimônio'}).click();
  await ficha.getByRole('button',{name:'Editar patrimônio e categoria'}).click();
  for(const [label,value] of Object.entries({'Categoria':'Munck','Unidade':'Ribeirão Preto','Data de aquisição':'2024-06-01','Valor de aquisição (R$)':v.value,'Valor residual (R$)':String(Number(v.value)*.25),'Vida útil em meses':'96','Custo de capital anual (%)':'9.5'}))await ficha.getByLabel(label,{exact:true}).fill(value);
  await ficha.getByRole('button',{name:'Salvar patrimônio'}).click();
  await expect(ficha.getByText(/Valor de aquisição \(R\$\): R\$/)).toBeVisible();

 }
 const month=new Date().toISOString().slice(0,7)+'-01';
 const now=new Date().toISOString().slice(0,10);
 for(const [i,v] of vehicles.entries()){
  console.log('[preparar] despesas, abastecimentos e serviços '+v.id);
  for(const [j,description] of ['Seguro mensal da frota','Filtros e lubrificação hidráulica'].entries()){
   await page.getByTestId('nav-finance').click();
   await page.getByRole('button',{name:'Registrar despesa',exact:true}).first().click();
   const d=page.getByRole('dialog');
   await d.getByTestId('field-assetId').selectOption(v.id);
   await d.getByTestId('field-amountMinor').fill(String(690+i*130+j*185));
   await d.getByTestId('field-description').fill(description);
   await d.getByTestId('field-occurredAt').fill(month);
   await d.getByRole('button',{name:/Confirmar/}).click();
   await expect(d).toHaveCount(0);
  }
  for(let j=0;j<2;j++){
   await page.getByTestId('nav-fuelings').click();
   await page.getByRole('button',{name:'Novo abastecimento',exact:true}).first().click();
   const d=page.getByRole('dialog');
   await d.getByTestId('field-assetId').selectOption(v.id);
   await d.getByTestId('field-fuelType').selectOption('diesel-s10');
   await d.getByTestId('field-fullTank').selectOption('yes');
   for(const [key,value] of Object.entries({liters:String(135+i*10+j*12),unitPriceMinor:'5.92',odometer:String(Number(v.km)-400+j*400),occurredAt:j===0?month:now}))await d.getByTestId('field-'+key).fill(value);
   await d.getByRole('button',{name:'Registrar abastecimento',exact:true}).click();await expect(d).toHaveCount(0);
  }
  await page.getByTestId('nav-customers').click();await page.getByRole('button',{name:'Novo cliente',exact:true}).first().click();
  let d=page.getByRole('dialog');
  await d.getByTestId('field-id').fill('CLI-'+i);await d.getByTestId('field-name').fill(['Construtora Vale Verde','Metalúrgica Horizonte','Pré-Moldados Ribeirão'][i]);
  await d.getByRole('button',{name:'Confirmar salvar'}).click();await expect(d).toHaveCount(0);
  await page.getByTestId('nav-service-orders').click();await page.getByRole('button',{name:'Novo serviço',exact:true}).first().click();d=page.getByRole('dialog');
  for(const [key,value] of Object.entries({customerId:'CLI-'+i,assetId:v.id,billingMode:'hour'}))await d.getByTestId('field-'+key).selectOption(value);
  await d.getByRole('textbox',{name:/^Serviço/}).fill(['Içamento de vigas pré-moldadas','Posicionamento de estruturas metálicas','Montagem de módulos de concreto'][i]);
  for(const [key,value] of Object.entries({address:'Distrito Industrial, Ribeirão Preto - SP',operator:['Marcos Ferreira','Paulo Nascimento','Rafael Martins'][i],scheduledAt:now+'T07:00',scheduledEnd:now+'T17:00',rateMinor:String(370+i*60),estimatedUnits:'8'}))await d.getByTestId('field-'+key).fill(value);
  await d.getByRole('button',{name:'Confirmar criar'}).click();await expect(d).toHaveCount(0);
  const row=page.locator('tbody tr').filter({hasText:['Içamento de vigas pré-moldadas','Posicionamento de estruturas metálicas','Montagem de módulos de concreto'][i]});
  const open=()=>row.getByRole('button',{name:/Ver detalhes/}).click();
  for(const [action,confirmation] of [['Autorizar OS','Confirmar autorizar os'],['Iniciar OS','Confirmar iniciar os']]){await open();await page.getByRole('button',{name:action,exact:true}).click();await page.getByRole('button',{name:confirmation,exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);}
  await open();await page.getByRole('button',{name:'Concluir OS',exact:true}).click();d=page.getByRole('dialog');
  await d.getByTestId('field-workedHours').fill(String(8+i));await d.getByTestId('field-actualCostMinor').fill(String(320+i*90));await d.getByTestId('field-dueDate').fill(new Date(Date.now()+30*86400000).toISOString().slice(0,10));await d.getByRole('button',{name:'Confirmar concluir os'}).click();await expect(d).toHaveCount(0);
 }
 const future=new Date(Date.now()+180*86400000).toISOString().slice(0,10);
 for(const [i,v] of vehicles.entries()){
  console.log('[preparar] manutenção, equipamentos e documentos '+v.id);
  await page.getByTestId('nav-documents').click();
  await page.getByRole('button',{name:'Novo documento',exact:true}).first().click();
  let d=page.getByRole('dialog');
  await d.getByTestId('field-assetId').selectOption(v.id);
  for(const [key,value] of Object.entries({id:'CRLV-'+v.id,type:'Licenciamento anual (CRLV)',number:String(2026000130+i),expiresAt:future}))await d.getByTestId('field-'+key).fill(value);
  await d.getByRole('button',{name:'Confirmar salvar'}).click();await expect(d).toHaveCount(0);
  await page.getByTestId('nav-preventive-plans').click();
  await page.getByRole('button',{name:'Novo plano preventivo',exact:true}).first().click();d=page.getByRole('dialog');
  await d.getByTestId('field-assetId').selectOption(v.id);await d.getByTestId('field-trigger-metric').selectOption('odometer');
  for(const [key,value] of Object.entries({name:'Revisão de óleo e filtros', 'trigger.interval':'10000','trigger.baseline':String(Number(v.km)-9000+i*800),'metadata.warningLead':'1500'}))await d.getByTestId('field-'+key.replaceAll('.','-')).fill(value);
  await d.getByRole('button',{name:'Criar plano',exact:true}).click();await expect(d).toHaveCount(0);
  await page.getByTestId('nav-work-orders').click();await page.getByRole('button',{name:'Nova ordem de serviço',exact:true}).first().click();d=page.getByRole('dialog');
  await d.getByTestId('field-assetId').selectOption(v.id);await d.getByTestId('field-type').selectOption('corrective');
  await d.getByTestId('field-title').fill(['Inspeção do sistema hidráulico','Revisão do conjunto de freios','Verificação de mangueiras e conexões'][i]);
  await d.getByTestId('field-priority').selectOption(i===1?'high':'normal');
  await d.getByRole('button',{name:'Criar ordem de serviço',exact:true}).click();await expect(d).toHaveCount(0);
  await page.getByTestId('nav-equipment').click();await page.getByRole('button',{name:'Novo equipamento',exact:true}).first().click();d=page.getByRole('dialog');
  await d.getByTestId('field-assetId').selectOption(v.id);
  for(const [key,value] of Object.entries({id:'EQ-'+v.id,name:['Guindaste articulado 32 t.m','Guindaste articulado 20 t.m','Guindaste articulado 48 t.m'][i],serialNumber:'GH-'+(202100+i),manufacturer:'Palfinger',model:['PK 32000','PK 20000','PK 48000'][i],capacityKg:String([32000,20000,48000][i]),reachM:String([14,10,18][i]),hourmeter:v.hours,inspectionDue:future}))await d.getByTestId('field-'+key).fill(value);
  await d.getByRole('button',{name:'Confirmar salvar'}).click();await expect(d).toHaveCount(0);
  await page.getByTestId('nav-checklists').click();await page.getByRole('button',{name:'Novo checklist',exact:true}).first().click();d=page.getByRole('dialog');
  await d.getByTestId('field-assetId').selectOption(v.id);await d.getByTestId('field-title').fill('Inspeção pré-operacional — '+v.plate);await d.getByTestId('field-status').selectOption(i===1?'attention':'ok');await d.getByRole('button',{name:'Confirmar salvar'}).click();await expect(d).toHaveCount(0);
 }
 await page.getByTestId('nav-inventory').click();
 for(const [sku,quantity] of [['FILTRO-HID-32','12'],['OLEO-HID-46','80'],['MANGUEIRA-3-4','16']]){
  await page.getByRole('button',{name:'Entrada de estoque',exact:true}).first().click();const d=page.getByRole('dialog');
  await d.getByTestId('field-sku').fill(sku);await d.getByTestId('field-quantity').fill(quantity);
  await d.getByRole('button',{name:/Confirmar/}).click();await expect(d).toHaveCount(0);
 }
 await startGPS();
 console.log('[preparar] banco persistido');
});
test('gravar sistema completo e emitir relatórios',async({browser},info)=>{
 test.skip(process.env.FROTA_FILM!=='1','Gravação comercial opcional');
 test.setTimeout(180000);
 const ctx=await browser.newContext({baseURL:'http://127.0.0.1:4173',viewport:{width:1440,height:900},recordVideo:{dir:info.outputDir,size:{width:1440,height:900}}});
 await attachBackend(ctx);
 const page=await ctx.newPage();page.setDefaultTimeout(8000);page.setDefaultNavigationTimeout(15000);
 const pause=ms=>page.waitForTimeout(ms);
 const video=page.video();
 try{
 await page.goto('/');
 await page.getByTestId('username').fill('gestor');
 await page.getByTestId('password').fill('frota-qa-film-2026');
 await page.getByTestId('auth-submit').click();
 const go=async(id,ms=1700)=>{console.log('[gravar] '+id);const nav=page.getByTestId('nav-'+id);await nav.click();await expect(nav).toHaveClass(/on/);await expect(page.locator('main h1')).toBeVisible();await pause(ms);};
 const save=async(button,filename)=>{const event=page.waitForEvent('download',{timeout:15000});await button.click();const item=await event;await item.saveAs(info.outputPath(filename));console.log('[exportação] '+filename);};
 await go('tracking',1800);
 await expect(page.getByText('Servidor conectado',{exact:true})).toBeVisible();
 for(const v of vehicles)await expect(page.getByRole('button',{name:v.plate,exact:true})).toBeVisible();
 await expect(page.getByRole('cell',{name:'Em movimento',exact:true}).first()).toBeVisible();
 await expect(page.getByRole('cell',{name:'Parado',exact:true})).toBeVisible();
 const mapPath='qa-artifacts/film-map/ribeirao-preto.pmtiles';
 await access(mapPath);await page.getByText('Mapa offline (.pmtiles)',{exact:true}).click();await page.getByLabel('Selecionar mapa local').setInputFiles(mapPath);await expect(page.getByText('Mapa offline (.pmtiles) · configurado',{exact:true})).toBeVisible();await expect(page.locator('.maplibregl-canvas')).toBeVisible();await pause(2500);
 await page.getByText('Mapa offline (.pmtiles) · configurado',{exact:true}).click();
 await page.getByRole('button',{name:'Mapa em tela cheia',exact:true}).click();await expect(page.locator('.map-expanded')).toBeVisible();await page.getByRole('button',{name:'Centralizar posições',exact:true}).click();await pause(8000);
 await page.getByRole('button',{name:'Sair da tela cheia',exact:true}).click();
 await page.getByRole('button',{name:vehicles[0].plate,exact:true}).scrollIntoViewIfNeeded();await pause(2200);
 await page.getByRole('button',{name:vehicles[0].plate,exact:true}).click();
 const local=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
 await page.getByLabel('Até',{exact:true}).fill(local(new Date(Date.now()+120000)));
 await page.getByRole('button',{name:'Consultar trajeto',exact:true}).click();
 await expect(page.getByText(/\d+ posições ·/)).toBeVisible({timeout:15000});
 console.log('[GPS] histórico na interface:',await page.getByText(/\d+ posições ·/).innerText());
 await page.getByText(/\d+ posições ·/).scrollIntoViewIfNeeded();await pause(1800);
 await page.getByRole('button',{name:'Reproduzir',exact:true}).click();
 await page.getByRole('button',{name:'Mapa em tela cheia',exact:true}).click();await expect(page.locator('.map-expanded')).toBeVisible();await page.getByRole('button',{name:'Centralizar posições',exact:true}).click();await pause(5500);
 await page.getByRole('button',{name:'Sair da tela cheia',exact:true}).click();
 await expect(page.getByText('Mapa base indisponível. As posições continuam na tabela.',{exact:true})).toHaveCount(0);
 await expect(page.getByText('WebGL não disponível. Consulte as coordenadas na tabela.',{exact:true})).toHaveCount(0);
 
 if(gpsError)throw gpsError;
 console.log('[GPS] navegação, mapa e histórico validados');
 await go('fleet',1300);
 await page.getByRole('button',{name:'Ver detalhes de MUNCK-01'}).click();
 const ficha=page.getByRole('region',{name:'Ficha do veículo'});
 await expect(ficha.getByRole('img',{name:'Foto de RTA4C21'})).toBeVisible();await ficha.scrollIntoViewIfNeeded();await pause(2400);
 for(const name of ['Comparativos','Patrimônio','Exportações']){
  console.log('[ficha] '+name);await ficha.getByRole('tab',{name,exact:true}).click();await pause(1100);
 }
 await save(ficha.getByRole('button',{name:'PDF executivo',exact:true}),'Ficha-MUNCK-01.pdf');
 await save(ficha.getByRole('button',{name:'Excel analítico',exact:true}),'Ficha-MUNCK-01.xlsx');
 for(const id of ['preventive-plans','service-orders','finance','analytics'])await go(id,1250);
 await go('reports');
 const reports=page.getByRole('region',{name:'Central de relatórios'});
 const catalog=reports.getByLabel('Tipo de relatório');
 for(const type of ['vehicle-profit','financial-detail','maintenance-history','fuel-consumption','commercial-margin']){
  await catalog.selectOption(type);
  await reports.getByRole('button',{name:'Gerar prévia',exact:true}).click();
  await expect(reports.locator('.reporting-preview')).toBeVisible();await pause(250);
  await save(reports.getByRole('button',{name:'Baixar PDF',exact:true}),type+'.pdf');
  await save(reports.getByRole('button',{name:'Baixar XLSX',exact:true}),type+'.xlsx');
 }
 await reports.getByRole('button',{name:'Emissão de fichas',exact:true}).click();
 await save(reports.getByRole('button',{name:'PDF executivo',exact:true}),'Frota-consolidada.pdf');
 await save(reports.getByRole('button',{name:'Excel analítico',exact:true}),'Frota-consolidada.xlsx');
 await pause(1000);
 await writeFile(info.outputPath('CREDITOS.txt'),'Dados fictícios e fotografias de referência, redimensionadas.\\n'+vehicles.map(v=>v.credit+' — '+v.source).join('\\n')+'\\nhttps://creativecommons.org/licenses/by-sa/4.0/\\nhttps://creativecommons.org/publicdomain/zero/1.0/');
 }finally{await ctx.close();}
 await video.saveAs(info.outputPath('ArtiSys-Frota-Completo.webm'));
});
