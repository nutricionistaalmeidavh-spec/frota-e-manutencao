import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
test.use({viewport:{width:1440,height:900},video:{mode:'on',size:{width:1440,height:900}}});
const vehicles=[
 {id:'MUNCK-01',plate:'RTA4C21',make:'Scania',model:'G Nextgen',year:'2021',km:'86420',hours:'2840',value:'468000',file:'https://upload.wikimedia.org/wikipedia/commons/0/0a/Scania_G_Nextgen_crane_truck_in_Sweden.jpg',credit:'DKjellby (CC0 1.0)',source:'https://commons.wikimedia.org/wiki/File:Scania_G_Nextgen_crane_truck_in_Sweden.jpg'},
 {id:'MUNCK-02',plate:'GHD7B63',make:'Mercedes-Benz',model:'Atego',year:'2004',km:'174560',hours:'5740',value:'295000',file:'https://upload.wikimedia.org/wikipedia/commons/e/e4/Mercedes-Benz_Atego_%28P1032721%29.jpg',credit:'Matti Blume (CC BY-SA 4.0)',source:'https://commons.wikimedia.org/wiki/File:Mercedes-Benz_Atego_(P1032721).jpg'},
 {id:'MUNCK-03',plate:'FTR9D84',make:'Mercedes-Benz',model:'Arocs 2646',year:'2024',km:'38410',hours:'1420',value:'628000',file:'https://upload.wikimedia.org/wikipedia/commons/5/53/MB_Arocs_2646_Kipper_mit_Ladekran_%28Berlin%2C_2026%29.jpg',credit:'JoachimKohler-HB (CC BY-SA 4.0)',source:'https://commons.wikimedia.org/wiki/File:MB_Arocs_2646_Kipper_mit_Ladekran_(Berlin,_2026).jpg'}
];
test('filme da ficha com frota contextualizada',async({page},info)=>{
 test.skip(process.env.FROTA_FILM!=='1','Gravação comercial opcional, sem rede no produto');
 test.setTimeout(540000);
 const pause=ms=>page.waitForTimeout(ms);
 await page.goto('/');
 await page.getByTestId('username').fill('gestor');
 await page.getByTestId('password').fill('frota-qa-film-2026');
 await page.getByTestId('auth-submit').click();
 await page.getByTestId('nav-settings').click();
 await page.getByLabel('Nome da empresa').fill('Horizonte Içamentos e Transportes');
 await page.getByRole('button',{name:'Salvar identidade'}).click();
 await expect(page.getByText('Identidade salva.',{exact:true})).toBeVisible();
 for(const v of vehicles){
  await page.getByTestId('nav-fleet').click();
  await page.getByRole('button',{name:'Novo veículo',exact:true}).click();
  const dialog=page.getByRole('dialog');
  for(const [key,value] of Object.entries({assetId:v.id,plate:v.plate,manufacturer:v.make,model:v.model,year:v.year,odometer:v.km,hourmeter:v.hours}))await dialog.getByTestId('field-'+key).fill(value);
  await dialog.getByRole('button',{name:'Cadastrar veículo',exact:true}).click();
  await page.getByRole('button',{name:'Ver detalhes de '+v.id}).click();
  const ficha=page.getByRole('region',{name:'Ficha do veículo'});
  await ficha.getByText('Fotos do veículo (0)',{exact:true}).click();
  let response;
  for(let attempt=0;attempt<4;attempt++){
   response=await fetch(v.file,{headers:{'user-agent':'ArtiSys-Frota-QA/1.0 (https://github.com/nutricionistaalmeidavh-spec/frota-e-manutencao)'},signal:AbortSignal.timeout(30000)});
   if(response.ok)break;
   if(![429,503].includes(response.status)||attempt===3)throw Error('Fotografia não disponível: '+v.id+' HTTP '+response.status);
   const retry=response.headers.get('retry-after'),seconds=Number(retry);
   const delay=retry&&Number.isFinite(seconds)?seconds*1000:retry&&Number.isFinite(Date.parse(retry))?Date.parse(retry)-Date.now():15000*(attempt+1);
   if(delay>120000)throw Error('O provedor solicitou intervalo superior a dois minutos; tente novamente mais tarde.');
   await response.body?.cancel();await pause(Math.max(15000,delay));
  }
  await ficha.getByLabel('Adicionar foto real').setInputFiles({name:v.id+'.jpg',mimeType:'image/jpeg',buffer:Buffer.from(await response.arrayBuffer())});
  await expect(ficha.getByRole('img',{name:'Foto de '+v.plate})).toBeVisible({timeout:15000});
  await ficha.getByRole('tab',{name:'Patrimônio'}).click();
  await ficha.getByRole('button',{name:'Editar patrimônio e categoria'}).click();
  for(const [label,value] of Object.entries({'Categoria':'Munck','Unidade':'Ribeirão Preto','Data de aquisição':'2024-06-01','Valor de aquisição (R$)':v.value,'Valor residual (R$)':String(Number(v.value)*.25),'Vida útil em meses':'96','Custo de capital anual (%)':'9.5'}))await ficha.getByLabel(label,{exact:true}).fill(value);
  await ficha.getByRole('button',{name:'Salvar patrimônio'}).click();
  await expect(ficha.getByText(/Valor de aquisição \(R\$\): R\$/)).toBeVisible();
  await pause(2200);
 }
 const month=new Date().toISOString().slice(0,7)+'-01';
 const now=new Date().toISOString().slice(0,10);
 for(const [i,v] of vehicles.entries()){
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
  for(const [key,value] of Object.entries({description:['Içamento de vigas pré-moldadas','Posicionamento de estruturas metálicas','Montagem de módulos de concreto'][i],address:'Distrito Industrial, Ribeirão Preto - SP',operator:['Marcos Ferreira','Paulo Nascimento','Rafael Martins'][i],scheduledAt:now+'T07:00',scheduledEnd:now+'T17:00',rateMinor:String(370+i*60),estimatedUnits:'8'}))await d.getByTestId('field-'+key).fill(value);
  await d.getByRole('button',{name:'Confirmar criar'}).click();await expect(d).toHaveCount(0);
  const row=page.locator('tbody tr').filter({hasText:['Içamento de vigas pré-moldadas','Posicionamento de estruturas metálicas','Montagem de módulos de concreto'][i]});
  const open=()=>row.getByRole('button',{name:/Ver detalhes/}).click();
  for(const [action,confirmation] of [['Autorizar OS','Confirmar autorizar os'],['Iniciar OS','Confirmar iniciar os']]){await open();await page.getByRole('button',{name:action,exact:true}).click();await page.getByRole('button',{name:confirmation,exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);}
  await open();await page.getByRole('button',{name:'Concluir OS',exact:true}).click();d=page.getByRole('dialog');
  await d.getByTestId('field-workedHours').fill(String(8+i));await d.getByTestId('field-actualCostMinor').fill(String(320+i*90));await d.getByTestId('field-dueDate').fill(new Date(Date.now()+30*86400000).toISOString().slice(0,10));await d.getByRole('button',{name:'Confirmar concluir os'}).click();await expect(d).toHaveCount(0);
 }
 await page.getByTestId('nav-fleet').click();
 await page.getByRole('button',{name:'Ver detalhes de MUNCK-01'}).click();
 const ficha=page.getByRole('region',{name:'Ficha do veículo'});
 await expect(ficha.getByRole('img',{name:'Foto de RTA4C21'})).toBeVisible();
 await ficha.scrollIntoViewIfNeeded();
 await pause(1800);
 for(const name of ['Patrimônio','Comparativos','Abastecimentos','Serviços','Financeiro','Exportações']){await ficha.getByRole('tab',{name,exact:true}).click();await pause(1800);}
 const download=page.waitForEvent('download');await ficha.getByRole('button',{name:'PDF executivo'}).click();await (await download).saveAs(info.outputPath('Ficha-executiva.pdf'));
 await page.getByTestId('nav-reports').click();await page.getByRole('button',{name:'Emissão de fichas',exact:true}).click();await pause(1800);
 await writeFile(info.outputPath('CREDITOS.txt'),'Dados fictícios e fotografias de referência, redimensionadas.\n'+vehicles.map(v=>v.credit+' — '+v.source).join('\n')+'\nhttps://creativecommons.org/licenses/by-sa/4.0/\nhttps://creativecommons.org/publicdomain/zero/1.0/');
});
