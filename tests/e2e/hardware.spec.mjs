import { test, expect } from '@playwright/test';
import { createStandaloneHost } from '../../runtime/host.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('assistente, telemetria, vigilância e auditoria com GPS simulado e SQLite real', async ({ page }) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'frota-gps-'));
  const devices = [],
    sent = [];
  const trackingApi = {
    status: async () => ({ online: true, configured: true }),
    devices: async () => devices,
    createDevice: async (d) => {
      const row = { ...d, id: 1, status: 'online', positionId: 2, lastUpdate: new Date().toISOString() };
      devices.push(row);
      return row;
    },
    positions: async () =>
      devices.map((d) => ({
        id: 2,
        deviceId: d.id,
        protocol: 'teltonika',
        speed: 0,
        latitude: -21,
        longitude: -47,
        valid: true,
        fixTime: new Date().toISOString(),
        serverTime: new Date().toISOString(),
        attributes: { ignition: false, motion: false, power: 12.5 },
      })),
    prepareStarter: async (x) => x,
    sendStarter: async (x) => sent.push(x),
  };
  const host = await createStandaloneHost({ dataDir, trackingApi });
  try {
    await page.exposeBinding('mockRpc', (_, m, params) => host.backend[m](params));
    await page.addInitScript(() => {
      globalThis.artisys = {
        tracking: {},
        ...Object.fromEntries(
          ['describe', 'authState', 'bootstrap', 'login', 'validate', 'logout', 'load', 'action'].map((m) => [
            m,
            (p) => globalThis.mockRpc(m, p),
          ]),
        ),
      };
    });
    await page.goto('/');
    const password = 'test-only-fleet-2026';
    await page.getByTestId('password').fill(password);
    await page.getByTestId('auth-submit').click();
    await page.getByTestId('nav-fleet').click();
    await page.getByRole('button', { name: 'Novo veículo', exact: true }).click();
    const dialog = page.getByRole('dialog');
    for (const [label, value] of [
      ['Código interno', 'TR001'],
      ['Placa', 'ABC1D23'],
      ['Fabricante', 'VW'],
      ['Modelo', 'Delivery'],
    ])
      await dialog.getByLabel(new RegExp(label)).fill(value);
    await dialog.getByRole('button', { name: 'Cadastrar veículo', exact: true }).click();
    await expect(dialog).toBeHidden();
    await page.getByTestId('nav-tracking').click();
    await page.locator('.tracking-workspace > label select').selectOption('TR001');
    await page.getByText('Configurar rastreador físico').click();
    await page.getByLabel('Protocolo do equipamento').selectOption('teltonika');
    await page.getByText('Identificar aparelho').click();
    await page.getByLabel('Fabricante').fill('Teltonika');
    await page.getByLabel('Modelo').fill('FMB920');
    await page.getByLabel('IMEI').fill('490154203237518');
    await page.getByText('Vincular rastreador').click();
    await expect(page.getByText('12.5 V')).toBeVisible();
    await page.getByText('Vigiar veículo estacionado').click();
    await expect(page.getByText('Desativar vigilância')).toBeVisible();
    await expect(page.getByLabel('Até', { exact: true })).toHaveCount(1);
    await page.getByText('Consultar histórico de alertas').click();
    await expect(page.getByLabel('Alertas até', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Consultar alertas', exact: true }).click();
    await expect(page.getByText(/alertas encontrados/)).toBeVisible();
    await page.getByText('Controle de partida e auditoria').click();
    await page.getByRole('combobox', { name: 'Operação', exact: true }).selectOption('release');
    await page.getByLabel(/Repita a placa/).fill('ABC1D23');
    await page.getByLabel('Senha do administrador').fill(password);
    page.once('dialog', (d) => d.accept());
    await page.getByText('Confirmar operação').click();
    await expect(page.getByText(/Liberação · Enviado/)).toBeVisible();
    expect(sent.map((x) => x.mode)).toEqual(['release']);
  } finally {
    await host.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
