import { test, expect } from '@playwright/test';
test.use({ viewport: { width: 1440, height: 900 }, video: { mode: 'on', size: { width: 1440, height: 900 } } });
test('ficha do veículo integra foto, indicadores e exportação no módulo Frota', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/');
  await page.getByTestId('username').fill('admin');
  await page.getByTestId('password').fill('strong-password-2026');
  await page.getByTestId('auth-submit').click();
  await page.getByTestId('nav-fleet').click();
  await page.getByRole('button', { name: 'Novo veículo', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Código interno/).fill('FICHA01');
  await dialog.getByLabel(/Placa/).fill('ABC1D23');
  await dialog.getByLabel(/Fabricante/).fill('Volkswagen');
  await dialog.getByLabel(/Modelo/).fill('Constellation');
  await dialog.getByRole('button', { name: 'Cadastrar veículo', exact: true }).click();
  await page.getByRole('button', { name: 'Ver detalhes de FICHA01' }).click();
  const ficha = page.getByRole('region', { name: 'Ficha do veículo', exact: true });
  await expect(ficha.getByText('Sem foto cadastrada')).toBeVisible();
  await expect(ficha.getByText('Receita', { exact: true })).toBeVisible();
  await page.waitForTimeout(900);
  expect(
    await ficha.evaluate(
      (el) =>
        !!(el.compareDocumentPosition(document.querySelector('.record-detail')) & Node.DOCUMENT_POSITION_FOLLOWING),
    ),
  ).toBeTruthy();
  await ficha.getByText('Fotos do veículo (0)', { exact: true }).click();
  const image = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 400;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#d6e4ed';
    ctx.fillRect(0, 0, 640, 400);
    ctx.fillStyle = '#a0a9ad';
    ctx.fillRect(0, 300, 640, 100);
    ctx.fillStyle = '#f5f5f5';
    ctx.fillRect(85, 170, 175, 130);
    ctx.fillStyle = '#29445b';
    ctx.fillRect(100, 183, 130, 54);
    ctx.fillStyle = '#34495e';
    ctx.fillRect(260, 270, 280, 30);
    ctx.fillStyle = '#e6a420';
    ctx.fillRect(278, 120, 25, 150);
    ctx.save();
    ctx.translate(288, 127);
    ctx.rotate(-0.45);
    ctx.fillRect(0, 0, 235, 18);
    ctx.restore();
    ctx.fillStyle = '#17212b';
    for (const x of [145, 375, 470]) {
      ctx.beginPath();
      ctx.arc(x, 305, 38, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#1e3444';
    ctx.font = '20px sans-serif';
    ctx.fillText('Imagem ilustrativa de teste', 30, 365);
    return c.toDataURL('image/png').split(',')[1];
  });
  await ficha
    .getByLabel('Adicionar foto real')
    .setInputFiles({ name: 'caminhao.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  await expect(ficha.getByRole('img', { name: 'Foto de ABC1D23', exact: true })).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1100);
  await ficha.getByRole('tab', { name: 'Patrimônio', exact: true }).click();
  await ficha.getByRole('button', { name: 'Editar patrimônio e categoria' }).click();
  await ficha.getByLabel('Valor de aquisição (R$)', { exact: true }).fill('120000');
  await ficha.getByRole('button', { name: 'Salvar patrimônio' }).click();
  await expect(ficha.getByText(/Valor de aquisição \(R\$\): R\$/)).toBeVisible();
  await page.waitForTimeout(900);
  await ficha.getByRole('tab', { name: 'Comparativos', exact: true }).click();
  await expect(ficha.getByText('Ranking da frota ativa (1)', { exact: true })).toBeVisible();
  await page.waitForTimeout(900);
  await ficha.getByRole('tab', { name: 'Exportações', exact: true }).click();
  const file = page.waitForEvent('download');
  await ficha.getByRole('button', { name: 'PDF executivo' }).click();
  expect((await file).suggestedFilename()).toMatch(/\.pdf$/);
  await expect(page.getByTestId('nav-fleet')).toHaveAttribute('aria-current', 'page');
  await page.getByTestId('nav-reports').click();
  await page.getByRole('button', { name: 'Emissão de fichas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Emissão de fichas de veículos' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Arquivos emitidos' })).toBeVisible();
  await expect(page.getByText('Dossiê 360° executivo', { exact: true })).toBeVisible();
  await page.waitForTimeout(1200);
});
