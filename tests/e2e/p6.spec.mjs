import { test, expect } from '@playwright/test';
test('despesas importadas e identidade da empresa em tela mobile', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByTestId('password').fill('p6-refinamentos-2026');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByText('Frota + Manutenção Preventiva')).toBeVisible();
  const nav = async (id) => {
    await page.getByRole('button', { name: 'Abrir navegação' }).click();
    await page.getByTestId('nav-' + id).click();
  };
  await nav('fleet-import');
  await page.getByText('Avançado: escolher colunas manualmente ou colar CSV').click();
  await page.getByLabel('Conteúdo CSV').fill('codigo;placa;km;horimetro\nP6;ABC1D23;1000;10');
  await page.getByRole('button', { name: 'Conferir linhas' }).click();
  await expect(page.getByText('1 linha(s) apta(s)')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Importar válidos' }).click();
  await expect(page.getByText('1 registro(s) importado(s)')).toBeVisible();
  await page.getByLabel('O que você vai importar').selectOption('expenses');
  await page.getByLabel('De qual caminhão é esta planilha?').selectOption('P6');
  await page
    .getByLabel('Conteúdo CSV')
    .fill(
      'codigo;descricao;data;valor;vencimento;pagamento;forma\nE1;Seguro;01/11/2026;100,01;10/11/2026;05/11/2026;PIX',
    );
  await page.getByRole('button', { name: 'Conferir linhas' }).click();
  await expect(page.getByText('1 linha(s) apta(s)')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Importar válidos' }).click();
  await expect(page.getByText('1 registro(s) importado(s)')).toBeVisible();
  await nav('finance');
  await expect(page.locator('tbody')).toContainText('Seguro');
  await page.getByLabel('De', { exact: true }).fill('2026-12-01');
  await expect(page.getByRole('heading', { name: 'Nenhum registro para os filtros escolhidos' })).toBeVisible();
  await expect(page.locator('tbody')).toHaveCount(0);
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page.locator('tbody')).toContainText('100,01');
  await page.screenshot({ path: testInfo.outputPath('p6-finance-mobile.png'), fullPage: true });
  await nav('settings');
  await page.getByLabel('Nome da empresa').fill('Loca Munck QA');
  await page.getByLabel('CPF/CNPJ').fill('123');
  await page.getByRole('button', { name: 'Salvar identidade' }).click();
  await expect(page.getByText('Identidade salva.', { exact: true })).toBeVisible();
  await nav('fleet');
  await nav('settings');
  await expect(page.getByLabel('Nome da empresa')).toHaveValue('Loca Munck QA');
  await page.screenshot({ path: testInfo.outputPath('p6-company-mobile.png'), fullPage: true });
});
test('perfil white-label é importado com confirmação e persiste', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('password').fill('Qa-Browser-2026!');
  await page.getByTestId('auth-submit').click();
  await page.getByTestId('nav-settings').click();
  await page.getByLabel('Importar perfil do cliente').setInputFiles({
    name: 'perfil.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ schema: 1, product: 'fleet-maintenance', company: { name: 'Frota Cliente QA' } }),
    ),
  });
  await expect(page.getByLabel('Nome da empresa')).toHaveValue('Frota Cliente QA');
  await expect(page.locator('.topbar strong')).not.toHaveText('Frota Cliente QA');
  await page.getByRole('button', { name: 'Salvar identidade' }).click();
  await expect(page.locator('.topbar strong')).toHaveText('Frota Cliente QA');
  await expect(page.locator('.nav-brand-copy strong')).toHaveText('Frota Cliente QA');
  await page.getByTestId('nav-fleet').click();
  await page.getByTestId('nav-settings').click();
  await expect(page.getByLabel('Nome da empresa')).toHaveValue('Frota Cliente QA');
});
