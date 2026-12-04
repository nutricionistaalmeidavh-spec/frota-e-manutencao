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
 test.setTimeout(240000);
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
  const response=await fetch(v.file,{headers:{'user-agent':'ArtiSys QA film/1.0'},signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('Fotografia não disponível: '+v.id+' HTTP '+response.status);
  await ficha.getByLabel('Adicionar foto real').setInputFiles({name:v.id+'.jpg',mimeType:'image/jpeg',buffer:Buffer.from(await response.arrayBuffer())});
  await expect(ficha.getByRole('img',{name:'Foto de '+v.plate})).toBeVisible({timeout:15000});
  await ficha.getByRole('tab',{name:'Patrimônio'}).click();
  await ficha.getByRole('button',{name:'Editar patrimônio e categoria'}).click();
  for(const [label,value] of Object.entries({'Categoria':'Munck','Unidade':'Ribeirão Preto','Data de aquisição':'2024-06-01','Valor de aquisição (R$)':v.value,'Valor residual (R$)':String(Number(v.value)*.25),'Vida útil em meses':'96','Custo de capital anual (%)':'9.5'}))await ficha.getByLabel(label,{exact:true}).fill(value);
  await ficha.getByRole('button',{name:'Salvar patrimônio'}).click();
  await expect(ficha.getByText(/Valor de aquisição \(R\$\): R\$/)).toBeVisible();
 }
 await page.getByTestId('nav-fleet').click();
 await page.getByRole('button',{name:'Ver detalhes de MUNCK-01'}).click();
 const ficha=page.getByRole('region',{name:'Ficha do veículo'});
 await expect(ficha.getByRole('img',{name:'Foto de RTA4C21'})).toBeVisible();
 await ficha.scrollIntoViewIfNeeded();
 await pause(1800);
 for(const name of ['Patrimônio','Comparativos','Exportações']){await ficha.getByRole('tab',{name,exact:true}).click();await pause(1800);}
 const download=page.waitForEvent('download');await ficha.getByRole('button',{name:'PDF executivo'}).click();await (await download).saveAs(info.outputPath('Ficha-executiva.pdf'));
 await page.getByTestId('nav-reports').click();await page.getByRole('button',{name:'Emissão de fichas',exact:true}).click();await pause(1800);
 await writeFile(info.outputPath('CREDITOS.txt'),'Dados fictícios e fotografias de referência, redimensionadas.\n'+vehicles.map(v=>v.credit+' — '+v.source).join('\n')+'\nhttps://creativecommons.org/licenses/by-sa/4.0/\nhttps://creativecommons.org/publicdomain/zero/1.0/');
});
