import { test, expect } from '@playwright/test';
test('Munck dashboard displays real monthly costs and optional GPS; vehicle tabs stay scoped', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('password').fill('qa-munck-dashboard-2026');
  await page.getByTestId('auth-submit').click();
  await page.getByTestId('profile-switch').selectOption('munck');
  await expect(page.getByTestId('nav-freights')).toHaveCount(0);
  await expect(page.getByText('Resultado do mês por caminhão', { exact: true })).toBeVisible();
  await expect(page.getByTestId('action-trackingOffline')).toContainText('Rastreamento não configurado');
  await page.getByTestId('nav-fleet-import').click();
  await page.getByText('Avançado: escolher colunas manualmente ou colar CSV').click();
  await page
    .getByLabel('Conteúdo CSV')
    .fill('codigo;placa;km;horimetro\nDEMO-A;AAA1A11;1500;20\nDEMO-B;BBB2B22;2500;30');
  await page.getByRole('button', { name: 'Conferir linhas' }).click();
  await expect(page.getByText('2 linha(s) apta(s)')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Importar válidos' }).click();
  await expect(page.getByText('2 registro(s) importado(s)')).toBeVisible();
  await page.getByTestId('nav-fleet').click();
  await page.getByRole('button', { name: 'Ver detalhes de DEMO-A' }).click();
  const sheet = page.getByRole('region', { name: 'Ficha do veículo' });
  await expect(sheet.getByRole('tab', { name: 'Resumo' })).toHaveAttribute('aria-selected', 'true');
  await expect(sheet).toContainText('1.500');
  await sheet.getByRole('tab', { name: 'Revisões' }).click();
  await expect(sheet).toContainText('Nenhum registro deste veículo.');
  await sheet.getByRole('tab', { name: 'Rastreamento' }).click();
  await expect(sheet).toContainText('Nenhum registro deste veículo.');
  await page.getByTestId('nav-overview').click();
  const result = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Resultado do mês por caminhão' }) })
    .last();
  await expect(result).toContainText('AAA1A11');
  await expect(result).toContainText('BBB2B22');
});
