import {test,expect} from '@playwright/test';
import {writeFile,readFile} from 'node:fs/promises';
import {PDFDocument} from 'pdf-lib';

test.use({viewport:{width:1366,height:768},video:'on',trace:'on'});
test.setTimeout(120000);
const field=(p,id)=>p.getByTestId('field-'+id);
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const detail=p=>p.locator('tbody tr').first().getByRole('button',{name:/Ver detalhes/}).click();
async function login(p,name){
 await p.goto('/');
 await p.getByTestId('username').fill(name);
 await p.getByTestId('password').fill('Frota-QA-local-2026!');
 await p.getByTestId('auth-submit').click();
 await expect(p.locator('main h1')).toBeVisible();
}
async function nav(p,id,mobile=false){
 if(mobile) await button(p,'Abrir navegação').click();
 await p.getByTestId('nav-'+id).click();
 await expect(p.getByTestId('nav-'+id)).toHaveAttribute('aria-current','page');
 await expect(p.locator('main h1')).toBeVisible();
}
async function vehicle(p,id,plate,km='42000'){
 await nav(p,'fleet');
 await button(p,'Novo veículo').click();
 await field(p,'assetId').fill(id);
 await field(p,'plate').fill(plate);
 await field(p,'odometer').fill(km);
 await button(p,'Cadastrar veículo').click();
 await expect(p.locator('tbody')).toContainText(id);
}
const observations=new WeakMap();
test.beforeEach(async({page})=>{
 const data={pageErrors:[],consoleErrors:[],steps:[]};observations.set(page,data);
 page.on('pageerror',e=>data.pageErrors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')data.consoleErrors.push(m.text())});
});
async function step(p,info,label,fn){
 const start=Date.now(),data=observations.get(p);
 try{
 await test.step(label,fn);
 const layout=await p.evaluate(()=>({width:innerWidth,documentWidth:document.documentElement.scrollWidth,heading:document.querySelector('main h1')?.textContent,visibleButtons:[...document.querySelectorAll('main button')].filter(e=>e.getClientRects().length).length,unnamedButtons:[...document.querySelectorAll('main button')].filter(e=>e.getClientRects().length&&!e.textContent.trim()&&!e.getAttribute('aria-label')&&!e.getAttribute('title')).length}));
 data.steps.push({label,status:'passed',ms:Date.now()-start,layout});
 }catch(e){data.steps.push({label,status:'failed',ms:Date.now()-start,error:String(e)});throw e}
 finally{await p.screenshot({path:info.outputPath('step-'+data.steps.length+'.png'),fullPage:true}).catch(()=>{})}
}
test.afterEach(async({page},info)=>{
 const data=observations.get(page);if(!data)return;
 await writeFile(info.outputPath('persona-findings.json'),JSON.stringify({persona:info.title,status:info.status, ...data},null,2));
 console.log('PERSONA_RESULT '+JSON.stringify({persona:info.title,status:info.status,...data}));
 expect(data.pageErrors,'Exceções JavaScript não tratadas').toEqual([]);
});
test('Carlos Mendes | proprietário de locadora Munck',async({page:p},info)=>{
 await step(p,info,'Primeiro acesso sem dados prévios',()=>login(p,'carlos.mendes'));
 await step(p,info,'Cadastrar empresa e veículo',async()=>{
 await nav(p,'settings');await p.getByLabel('Nome da empresa').fill('Horizonte Içamentos e Transportes');await button(p,'Salvar identidade').click();
 await expect(p.getByText('Identidade salva.',{exact:true})).toBeVisible();
 await vehicle(p,'HZ-07','GHT3K28');
 });
 await step(p,info,'Ficha individual e ausência explícita de fotografia',async()=>{
 await button(p,'Ver detalhes de HZ-07').click();
 const ficha=p.getByRole('region',{name:'Ficha do veículo',exact:true});
 await expect(ficha.getByText('Sem foto cadastrada')).toBeVisible();
 await expect(ficha.getByText('Receita',{exact:true})).toBeVisible();
 await ficha.getByRole('tab',{name:'Patrimônio',exact:true}).click();
 await ficha.getByRole('button',{name:'Editar patrimônio e categoria'}).click();
 await ficha.getByLabel('Valor de aquisição (R$)',{exact:true}).fill('390000');
 await ficha.getByRole('button',{name:'Salvar patrimônio'}).click();
 await expect(ficha.getByText(/Valor de aquisição \(R\$\): R\$/)).toBeVisible();
 });
 await step(p,info,'Exportar PDF e validar conteúdo legível pelo parser',async()=>{
 const ficha=p.getByRole('region',{name:'Ficha do veículo',exact:true});
 await ficha.getByRole('tab',{name:'Exportações',exact:true}).click();
 const [d]=await Promise.all([p.waitForEvent('download'),ficha.getByRole('button',{name:'PDF executivo'}).click()]);
 const file=info.outputPath('dossie-carlos.pdf');await d.saveAs(file);
 expect((await PDFDocument.load(await readFile(file))).getPageCount()).toBeGreaterThan(0);
 });
});
test('Renata Alves | encarregada de frota e manutenção',async({page:p},info)=>{
 await login(p,'renata.alves');
 await step(p,info,'Cadastrar caminhão e corrigir quilometragem',async()=>{
 await vehicle(p,'HT-12','FRT5H21','1000');
 await nav(p,'readings');await button(p,'Ver detalhes de HT-12').click();await button(p,'Salvar').click();
 await field(p,'odometer').fill('1100');await field(p,'hourmeter').fill('12');
 await button(p,'Registrar leitura').click();await expect(p.getByText('1.100')).toBeVisible();
 await nav(p,'fleet');await expect(p.locator('tbody')).toContainText('1.100');
 });
 await step(p,info,'Consultar preventivas, oficina, estoque e agenda',async()=>{
 for(const id of ['preventive-plans','work-orders','inventory','schedule'])await nav(p,id);
 });
 await step(p,info,'Persistência após recarregar e autenticar',async()=>{
 await p.reload();await p.getByTestId('username').fill('renata.alves');await p.getByTestId('password').fill('Frota-QA-local-2026!');await p.getByTestId('auth-submit').click();
 await nav(p,'fleet');await expect(p.locator('tbody')).toContainText('HT-12');
 });
});
test('Patrícia Gomes | comercial e financeiro',async({page:p},info)=>{
 await login(p,'patricia.gomes');await vehicle(p,'HZ-09','FRT2J58');
 await step(p,info,'Cliente e orçamento de içamento',async()=>{
 await nav(p,'customers');await button(p,'Novo cliente').click();await field(p,'id').fill('C-ESTRUT');await field(p,'name').fill('Estruturas Vale Verde');await button(p,'Confirmar salvar').click();
 await expect(p.locator('tbody')).toContainText('Estruturas Vale Verde');
 await nav(p,'service-orders');await button(p,'Novo serviço').click();
 await field(p,'customerId').selectOption('C-ESTRUT');await p.getByLabel('Veículo',{exact:false}).selectOption('HZ-09');
 await p.getByRole('dialog').getByRole('textbox',{name:/^Serviço/}).fill('Içamento de estrutura metálica');
 await field(p,'address').fill('Distrito Industrial, Ribeirão Preto');await field(p,'operator').fill('Marcos Lima');
 await field(p,'scheduledAt').fill('2026-12-08T08:00');await field(p,'scheduledEnd').fill('2026-12-08T12:00');
 await field(p,'billingMode').selectOption('hour');await field(p,'rateMinor').fill('150');await field(p,'estimatedUnits').fill('2');
 await button(p,'Confirmar criar').click();await expect(p.locator('tbody')).toContainText('Içamento de estrutura metálica');
 });
 await step(p,info,'Autorizar, iniciar e concluir serviço',async()=>{
 await detail(p);await button(p,'Autorizar OS').click();await button(p,'Confirmar autorizar os').click();await expect(p.locator('tbody')).toContainText('Autorizada');
 await detail(p);await button(p,'Iniciar OS').click();await button(p,'Confirmar iniciar os').click();await expect(p.locator('tbody')).toContainText('Em execução');
 await detail(p);await button(p,'Concluir OS').click();await field(p,'workedHours').fill('3');await field(p,'actualCostMinor').fill('80');await field(p,'dueDate').fill('2026-12-22');await button(p,'Confirmar concluir os').click();await expect(p.locator('tbody')).toContainText('Concluída');
 });
 await step(p,info,'Receita de R$450 e recebimento parcial de R$100',async()=>{
 await nav(p,'receivables');await expect(p.locator('tbody')).toContainText('450,00');
 await detail(p);await button(p,'Registrar recebimento').click();await field(p,'amountMinor').fill('100');await button(p,'Confirmar registrar recebimento').click();
 await expect(p.locator('tbody')).toContainText('350,00');
 });
});
test('Eduardo Rocha | despachante de transporte',async({page:p},info)=>{
 await login(p,'eduardo.rocha');await vehicle(p,'TR-18','FRT4C21','1000');
 await step(p,info,'Cadastrar motorista e frete',async()=>{
 await nav(p,'drivers');await button(p,'Novo motorista').click();await field(p,'partyId').fill('MARCOS-LIMA');await field(p,'licenseNumber').fill('123456');await field(p,'licenseExpiresAt').fill('2028-12-31');await button(p,'Confirmar salvar').click();await expect(p.locator('tbody')).toContainText('MARCOS-LIMA');
 await nav(p,'freights');await button(p,'Novo frete').click();await field(p,'customerPartyId').fill('VALE-VERDE');await field(p,'origin').fill('Ribeirão Preto');await field(p,'destination').fill('Uberaba');await p.getByRole('textbox',{name:'Descrição da carga'}).fill('Perfis metálicos');await field(p,'priceMinor').fill('500');await button(p,'Criar frete').click();await expect(p.locator('tbody')).toContainText('Ribeirão Preto');
 });
 await step(p,info,'Despachar viagem e lançar pedágio',async()=>{
 await detail(p);await button(p,'Iniciar viagem').click();await p.getByRole('combobox',{name:'Veículo da frota'}).selectOption('TR-18');await p.getByRole('combobox',{name:'Motorista cadastrado'}).selectOption('MARCOS-LIMA');await field(p,'odometerStart').fill('1000');await button(p,'Confirmar iniciar viagem').click();await expect(p.locator('tbody')).toContainText('Em viagem');
 await detail(p);await button(p,'Despesa da viagem').click();await field(p,'description').fill('Pedágio');await field(p,'amountMinor').fill('50');await button(p,'Confirmar despesa da viagem').click();await expect(p.locator('tbody')).toContainText('R$ 50,00');
 });
});
test('Marcos Lima | operador em campo no celular',async({page:p},info)=>{
 await p.setViewportSize({width:390,height:844});await login(p,'marcos.lima');
 await step(p,info,'Navegação móvel e área de trabalho',async()=>{
 for(const id of ['field','checklists','fleet'])await nav(p,id,true);
 });
 await step(p,info,'Abrir e cancelar cadastro sem gravar',async()=>{
 await button(p,'Novo veículo').click();const dialog=p.getByRole('dialog');await expect(dialog).toBeVisible();
 await p.keyboard.press('Escape');
 // Sem editar: Escape deve fechar ou oferecer saída clara; capturar estado.
 await expect(dialog).not.toBeVisible();
 });
});
test('Luciana Prado | responsável pelo GPS e administração',async({page:p},info)=>{
 await login(p,'luciana.prado');
 await step(p,info,'Traccar ausente não bloqueia gestão',async()=>{
 await nav(p,'tracking');await expect(p.getByText('Rastreamento não configurado',{exact:true})).toBeVisible();
 await expect(p.getByText('Nenhum dispositivo vinculado.',{exact:true})).toBeVisible();
 await vehicle(p,'GPS-05','FRT6B12');
 });
 await step(p,info,'Backup administrativo e reabertura',async()=>{
 await nav(p,'settings');await button(p,'Criar cópia local').click();await button(p,'Confirmar criar cópia local').click();await expect(p.getByText('Criar cópia local concluído.',{exact:false})).toBeVisible();
 });
});
