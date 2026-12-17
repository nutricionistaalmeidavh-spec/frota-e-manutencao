import { test, expect } from '@playwright/test';
const sizes = [
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
  { width: 390, height: 844 },
];
for (const size of sizes)
  test('P3 layout and keyboard ' + size.width + 'x' + size.height, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await page.getByTestId('password').fill('p3-visual-qa-2026');
    await page.getByTestId('auth-submit').click();
    const mobile = size.width <= 800,
      sidebar = page.locator('#primary-navigation'),
      menu = page.getByRole('button', { name: 'Abrir navegação', exact: true });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (mobile) {
      await expect(sidebar).toHaveAttribute('inert', '');
      await menu.click();
      await expect(sidebar).not.toHaveAttribute('inert', '');
      await page.keyboard.press('Escape');
      await expect(sidebar).toHaveAttribute('inert', '');
      await expect(menu).toBeFocused();
    }
    const nav = async (id) => {
      if (mobile) await menu.click();
      await page.getByTestId('nav-' + id).click();
      await expect(page.locator('.page-heading')).toHaveAttribute('data-screen', id);
    };
    const overflow = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(2);
    await nav('fleet');
    await page.getByRole('button', { name: 'Novo veículo', exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('field-assetId').fill('MUNCK-QA');
    await dialog.getByTestId('field-plate').fill('ABC1D23');
    await dialog.getByTestId('field-odometer').fill('154000');
    await dialog.getByTestId('field-hourmeter').fill('2000');
    await dialog.getByRole('button', { name: 'Cadastrar veículo', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: 'Ver detalhes de MUNCK-QA' }).click();
    await expect(page.getByRole('region', { name: 'Ficha do veículo' })).toBeVisible();
    await overflow();
    await page.screenshot({ path: info.outputPath('fleet.png'), fullPage: true });
    await nav('finance');
    await page.getByRole('button', { name: 'Registrar despesa', exact: true }).first().click();
    const expense = page.getByRole('dialog');
    await expense.getByTestId('field-assetId').selectOption('MUNCK-QA');
    await expense.getByTestId('field-amountMinor').fill('250');
    await expense.getByTestId('field-description').fill('Troca de filtro hidráulico');
    await expense.getByTestId('field-occurredAt').fill(new Date().toISOString().slice(0, 10));
    await expense.getByRole('button', { name: /Confirmar/ }).click();
    await expect(expense).toHaveCount(0);
    await expect(page.locator('tbody')).toContainText('Troca de filtro hidráulico');
    await overflow();
    await page.screenshot({ path: info.outputPath('finance.png'), fullPage: true });
    await nav('overview');
    await expect(page.getByRole('heading', { name: 'Resultado do mês por caminhão' })).toBeVisible();
    await overflow();
    await page.screenshot({ path: info.outputPath('overview.png'), fullPage: true });
    await nav('tracking');
    await expect(page.getByRole('heading', { name: 'Localização da frota' })).toBeVisible();
    await overflow();
    await page.screenshot({ path: info.outputPath('tracking.png'), fullPage: true });
    await nav('reports');
    await expect(page.locator('.page-heading')).toHaveAttribute('data-screen', 'reports');
    await overflow();
    await page.screenshot({ path: info.outputPath('reports.png'), fullPage: true });
    expect(errors).toEqual([]);
  });
test('semantic token foregrounds meet WCAG AA for normal text', async ({ page }) => {
  await page.goto('/');
  const ratios = await page.evaluate(() => {
    const lum = (rgb) =>
      rgb
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const rgb = (s) => {
      const h = s.trim().replace('#', '');
      return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    };
    return ['good', 'warn', 'danger', 'info', 'neutral'].map((tone) => {
      const el = document.createElement('span');
      el.dataset.tone = tone;
      document.body.append(el);
      const cs = getComputedStyle(el),
        f = lum(rgb(cs.getPropertyValue('--tone-fg'))),
        b = lum(rgb(cs.getPropertyValue('--tone-bg')));
      el.remove();
      return { tone, ratio: (Math.max(f, b) + 0.05) / (Math.min(f, b) + 0.05) };
    });
  });
  for (const a of ratios) expect(a.ratio, a.tone).toBeGreaterThanOrEqual(4.5);
});
