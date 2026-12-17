import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
test('importação, orçamento, execução e recebimento comercial', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.getByTestId('password').fill('senha-e2e-comercial-2026');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByText('Frota + Manutenção Preventiva')).toBeVisible();
  await page.getByTestId('nav-settings').click();
  await page.getByLabel('Nome da empresa').fill('Loca Munck QA');
  await page.getByRole('button', { name: 'Salvar identidade' }).click();
  await expect(page.getByText('Identidade salva.', { exact: true })).toBeVisible();
  await page.getByTestId('nav-fleet-import').click();
  await page.getByText('Avançado: escolher colunas manualmente ou colar CSV').click();
  await page.getByLabel('Conteúdo CSV').fill('codigo;placa;km;horimetro\nV-E2E;ABC1D23;1500;10');
  await page.getByRole('button', { name: 'Conferir linhas' }).click();
  await expect(page.getByText('1 linha(s) apta(s)')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Importar válidos' }).click();
  await expect(page.getByText('1 registro(s) importado(s)')).toBeVisible();
  await page.getByTestId('nav-customers').click();
  await page.getByRole('button', { name: 'Novo cliente', exact: true }).click();
  await page.getByTestId('field-id').fill('C-E2E');
  await page.getByTestId('field-name').fill('Cliente de teste');
  await page.getByRole('button', { name: 'Confirmar salvar' }).click();
  await expect(page.locator('tbody')).toContainText('Cliente de teste');
  await page.getByTestId('nav-service-orders').click();
  await page.getByRole('button', { name: 'Novo serviço', exact: true }).click();
  const field = (key) => page.getByTestId('field-' + key);
  await field('customerId').selectOption('C-E2E');
  await page.getByLabel('Veículo', { exact: false }).selectOption('V-E2E');
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: /^Serviço/ })
    .fill('Içamento de equipamento');
  await field('address').fill('Rua de teste');
  await field('operator').fill('Operador de teste');
  await field('scheduledAt').fill('2026-12-05T10:00');
  await field('scheduledEnd').fill('2026-12-05T15:00');
  await page.getByTestId('field-billingMode').selectOption('hour');
  await field('rateMinor').fill('150');
  await field('estimatedUnits').fill('2');
  await page.getByRole('button', { name: 'Confirmar criar' }).click();
  await expect(page.locator('tbody')).toContainText('Içamento de equipamento');
  const detail = () =>
    page
      .locator('tbody tr')
      .first()
      .getByRole('button', { name: /Ver detalhes/ })
      .click();
  await detail();
  await page.getByRole('button', { name: 'Autorizar OS', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar autorizar os', exact: true }).click();
  await expect(page.locator('tbody')).toContainText('Autorizada');
  await detail();
  await page.getByRole('button', { name: 'Iniciar OS', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar iniciar os', exact: true }).click();
  await expect(page.locator('tbody')).toContainText('Em execução');
  await detail();
  await page.getByRole('button', { name: 'Concluir OS', exact: true }).click();
  await field('workedHours').fill('3');
  await field('actualCostMinor').fill('80');
  await field('dueDate').fill('2026-12-20');
  await page.getByRole('button', { name: 'Confirmar concluir os', exact: true }).click();
  await expect(page.locator('tbody')).toContainText('Concluída');
  await detail();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar PDF da OS / orçamento' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  const pdf = await PDFDocument.load(await readFile(await download.path()));
  expect(pdf.getAuthor()).toBe('Loca Munck QA');
  await page.getByTestId('nav-receivables').click();
  await expect(page.locator('tbody')).toContainText('450,00');
  await detail();
  await page.getByRole('button', { name: 'Registrar recebimento', exact: true }).click();
  await field('amountMinor').fill('100');
  await page.getByRole('button', { name: 'Confirmar registrar recebimento' }).click();
  await expect(page.locator('tbody')).toContainText('350,00');
  await page.screenshot({ path: testInfo.outputPath('commercial-receivables.png'), fullPage: true });
});
