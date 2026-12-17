import { test, expect } from '@playwright/test';
test('tracking stays optional and core fleet remains operational without a server', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('password').fill('tracking-test-2026');
  await page.getByTestId('auth-submit').click();
  await page.getByTestId('nav-tracking').click();
  await expect(page.getByText('Rastreamento não configurado', { exact: true })).toBeVisible();
  await expect(page.getByText('Nenhum dispositivo vinculado.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Vincular celular' })).toHaveCount(0);
  await page.getByTestId('nav-fleet').click();
  await expect(page.getByRole('heading', { name: 'Frota e Máquinas' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Novo veículo' })).toBeVisible();
});
