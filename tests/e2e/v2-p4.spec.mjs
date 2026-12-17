import { test, expect } from '@playwright/test';
test('P4 pagina registros e conserva foco durante busca', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('password').fill('teste-p4-2026');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByText('Frota + Manutenção Preventiva')).toBeVisible();
  await page.getByTestId('nav-fleet-import').click();
  const csv =
    'codigo;placa;km;horimetro\n' +
    Array.from(
      { length: 55 },
      (_, i) => 'P4-' + String(i).padStart(3, '0') + ';ABC' + String(i).padStart(4, '0') + ';1000;10',
    ).join('\n');
  await page.getByText('Avançado: escolher colunas manualmente ou colar CSV').click();
  await page.getByLabel('Conteúdo CSV').fill(csv);
  await page.getByRole('button', { name: 'Conferir linhas' }).click();
  await expect(page.getByText('55 linha(s) apta(s)')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Importar válidos' }).click();
  await expect(page.getByText('55 registro(s) importado(s)')).toBeVisible();
  await page.getByTestId('nav-fleet').click();
  await expect(page.locator('tbody tr')).toHaveCount(50);
  await page.getByRole('button', { name: 'Próxima', exact: true }).click();
  await expect(page.locator('tbody tr')).toHaveCount(5);
  await expect(page.getByText('Página 2 de 2 · 55 registros')).toBeVisible();
  const search = page.getByRole('searchbox');
  await search.fill('P4-054');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(search).toBeFocused();
  await expect(page.locator('tbody')).toContainText('P4-054');
  await page.getByRole('button', { name: 'Ajuda sobre Frota e Máquinas' }).click();
  await expect(page.getByRole('region', { name: 'Ajuda contextual' })).toBeVisible();
});
