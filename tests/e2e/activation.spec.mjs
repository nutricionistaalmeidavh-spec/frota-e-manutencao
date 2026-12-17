import { test, expect } from '@playwright/test';
test('edição comercial exige código antes de configurar administrador', async ({ page }) => {
  await page.addInitScript(() => {
    window.artisys = {
      license: {
        status: async () => ({ active: false }),
        activate: async ({ email, code }) => {
          if (code !== '012345' || email !== 'qa@example.invalid') throw Error('Código recusado');
          return { active: true };
        },
      },
      authState: async () => ({ hasUsers: false }),
    };
  });
  await page.goto('/');
  await expect(page.getByText('Configure seu administrador')).toHaveCount(0);
  await page.getByLabel('E-mail da licença').fill('qa@example.invalid');
  await page.getByLabel('Código de ativação').fill('111111');
  await page.getByText('Ativar Frota', { exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Código recusado');
  await page.getByLabel('Código de ativação').fill('012345');
  await page.getByText('Ativar Frota', { exact: true }).click();
  await expect(page.getByText('Configure seu administrador')).toBeVisible();
});
