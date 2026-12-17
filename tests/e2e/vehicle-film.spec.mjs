import { test, expect } from '@playwright/test';
import { readFile, writeFile, mkdir, mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { createStandaloneHost } from '../../runtime/host.mjs';
import { createTraccarClient } from '../../runtime/traccar-client.mjs';
import { sendDemoPosition, demoFrame } from '../../tooling/tracking-demo.mjs';
test.use({
  viewport: { width: 1440, height: 900 },
  video: 'off',
  actionTimeout: 8000,
  navigationTimeout: 15000,
  locale: 'pt-BR',
  timezoneId: 'America/Sao_Paulo',
  launchOptions: { args: ['--lang=pt-BR'] },
});
const vehicles = [
  {
    id: 'MUNCK-01',
    plate: 'RTA4C21',
    make: 'Scania',
    model: 'G Nextgen',
    year: '2021',
    km: '86420',
    hours: '2840',
    value: '468000',
    file: 'https://upload.wikimedia.org/wikipedia/commons/0/0a/Scania_G_Nextgen_crane_truck_in_Sweden.jpg',
    credit: 'DKjellby (CC0 1.0)',
    source: 'https://commons.wikimedia.org/wiki/File:Scania_G_Nextgen_crane_truck_in_Sweden.jpg',
  },
  {
    id: 'MUNCK-02',
    plate: 'GHD7B63',
    make: 'Mercedes-Benz',
    model: 'Atego',
    year: '2004',
    km: '174560',
    hours: '5740',
    value: '295000',
    file: 'https://upload.wikimedia.org/wikipedia/commons/e/e4/Mercedes-Benz_Atego_%28P1032721%29.jpg',
    credit: 'Matti Blume (CC BY-SA 4.0)',
    source: 'https://commons.wikimedia.org/wiki/File:Mercedes-Benz_Atego_(P1032721).jpg',
  },
  {
    id: 'MUNCK-03',
    plate: 'FTR9D84',
    make: 'Mercedes-Benz',
    model: 'Arocs 2646',
    year: '2024',
    km: '38410',
    hours: '1420',
    value: '628000',
    file: 'https://upload.wikimedia.org/wikipedia/commons/5/53/MB_Arocs_2646_Kipper_mit_Ladekran_%28Berlin%2C_2026%29.jpg',
    credit: 'JoachimKohler-HB (CC BY-SA 4.0)',
    source: 'https://commons.wikimedia.org/wiki/File:MB_Arocs_2646_Kipper_mit_Ladekran_(Berlin,_2026).jpg',
  },
];
const statePath = 'qa-artifacts/vehicle-film/state.json';
test.describe.configure({ mode: 'serial' });
let host,
  dir,
  api,
  gpsTimer,
  gpsError,
  auth,
  links = [],
  tick = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label) {
  for (let i = 0; i < 45; i++) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {}
    await wait(1000);
  }
  throw Error('Timeout: ' + label);
}
async function attachBackend(context) {
  await context.exposeBinding('filmRpc', (_source, method, params) => host.backend[method](params));
  await context.addInitScript(() => {
    globalThis.artisys = Object.fromEntries(
      ['describe', 'authState', 'bootstrap', 'login', 'validate', 'logout', 'load', 'action'].map((m) => [
        m,
        (p) => globalThis.filmRpc(m, p),
      ]),
    );
  });
}
test.beforeAll(async () => {
  if (process.env.FROTA_FILM !== '1') return;
  test.setTimeout(120000);
  const base = 'http://127.0.0.1:8082/api';
  await until(async () => (await fetch(base + '/server', { signal: AbortSignal.timeout(3000) })).ok, 'Traccar local');
  const email = 'film-' + randomUUID() + '@example.invalid',
    password = randomUUID() + randomUUID();
  const user = await fetch(base + '/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Gravação isolada', email, password }),
  });
  expect(user.ok).toBeTruthy();
  const session = await fetch(base + '/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, password }),
  });
  expect(session.ok).toBeTruthy();
  const cookie = session.headers
    .getSetCookie()
    .map((x) => x.split(';')[0])
    .join('; ');
  const tokenResponse = await fetch(base + '/session/token', {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ expiration: new Date(Date.now() + 86400000).toISOString() }),
  });
  expect(tokenResponse.ok).toBeTruthy();
  const token = await tokenResponse.text();
  api = createTraccarClient({
    getConfig: async () => ({ token, apiUrl: base, publicUrl: 'https://gps.example.invalid' }),
  });
  expect((await api.status()).online).toBeTruthy();
  expect(await api.devices()).toHaveLength(0);
  dir = await mkdtemp(join(tmpdir(), 'frota-film-'));
  host = await createStandaloneHost({ dataDir: dir, trackingApi: api });
  await host.backend.bootstrap({ username: 'gestor', password: 'frota-qa-film-2026' });
  const login = await host.backend.login({ username: 'gestor', password: 'frota-qa-film-2026' });
  auth = { sessionId: login.session.id, token: login.token };
  console.log('[GPS] servidor real conectado');
});
test.afterAll(async () => {
  clearInterval(gpsTimer);
  await host?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
});
async function startGPS() {
  const call = (action, input) => host.backend.action({ screenId: 'tracking', action, input, auth });
  for (const v of vehicles) links.push(await call('link', { assetId: v.id }));
  const send = async (n, now) => {
    const frame = demoFrame(n, now);
    for (let i = 0; i < links.length; i++) {
      const p = frame[i];
      if (p) await sendDemoPosition(links[i].identifier, p);
    }
  };
  const now = Date.now();
  for (let n = 0; n < 12; n++) {
    await send(n, Date.now());
    await wait(2100);
  }
  await until(async () => {
    const d = await host.backend.load({ screenId: 'tracking', auth });
    return (
      d.rows.length === 3 &&
      d.rows.every((r) => r.payload.position) &&
      d.rows.filter((r) => r.payload.state === 'moving').length === 2 &&
      d.rows.filter((r) => r.payload.state === 'stopped').length === 1
    );
  }, 'três dispositivos com GPS real');
  const historic = await until(async () => {
    const h = await call('history', {
      assetId: vehicles[0].id,
      from: new Date(now - 60000).toISOString(),
      to: new Date(Date.now() + 1000).toISOString(),
    });
    return h.points.length > 3 ? h : null;
  }, 'histórico real com pelo menos quatro posições');
  expect(historic.points.length).toBeGreaterThan(3);
  console.log('[GPS] três dispositivos, histórico persistido:', historic.points.length);
  const point = demoFrame(15)[0];
  await call('geofence', {
    assetId: vehicles[0].id,
    name: 'Portão da obra Vale Verde',
    latitude: point.latitude,
    longitude: point.longitude,
    radius: 70,
  });

  tick = 12;
  let inflight = false;
  gpsTimer = setInterval(async () => {
    if (inflight) return;
    inflight = true;
    try {
      await send(tick++, Date.now());
    } catch (e) {
      gpsError = e;
      console.error('[GPS]', e.message);
    } finally {
      inflight = false;
    }
  }, 2200);
}

test('preparar banco da frota', async ({ page }) => {
  test.skip(process.env.FROTA_FILM !== '1', 'Gravação comercial opcional, sem rede no produto');
  test.setTimeout(240000);
  await mkdir('qa-artifacts/vehicle-film', { recursive: true });
  const pause = (ms) => page.waitForTimeout(ms);
  await attachBackend(page.context());
  await page.goto('/');
  await page.getByTestId('username').fill('gestor');
  await page.getByTestId('password').fill('frota-qa-film-2026');
  await page.getByTestId('auth-submit').click();
  await page.getByTestId('nav-settings').click();
  await page.getByLabel('Nome da empresa').fill('Horizonte Içamentos e Transportes');
  await page.getByRole('button', { name: 'Salvar identidade' }).click();
  await expect(page.getByText('Identidade salva.', { exact: true })).toBeVisible();
  for (const v of vehicles) {
    console.log('[preparar] veículo ' + v.id);
    await page.getByTestId('nav-fleet').click();
    await page.getByRole('button', { name: 'Novo veículo', exact: true }).click();
    const dialog = page.getByRole('dialog');
    for (const [key, value] of Object.entries({
      assetId: v.id,
      plate: v.plate,
      manufacturer: v.make,
      model: v.model,
      year: v.year,
      odometer: v.km,
      hourmeter: v.hours,
    }))
      await dialog.getByTestId('field-' + key).fill(value);
    await dialog.getByRole('button', { name: 'Cadastrar veículo', exact: true }).click();
    await page.getByRole('button', { name: 'Ver detalhes de ' + v.id }).click();
    const ficha = page.getByRole('region', { name: 'Ficha do veículo' });
    await ficha.getByText('Fotos do veículo (0)', { exact: true }).click();
    await ficha
      .getByLabel('Adicionar foto real')
      .setInputFiles({
        name: v.id + '.jpg',
        mimeType: 'image/jpeg',
        buffer: await readFile('qa-artifacts/film-photos/' + v.id + '.jpg'),
      });
    await expect(ficha.getByRole('img', { name: 'Foto de ' + v.plate })).toBeVisible({ timeout: 15000 });
    await ficha.getByRole('tab', { name: 'Patrimônio' }).click();
    await ficha.getByRole('button', { name: 'Editar patrimônio e categoria' }).click();
    for (const [label, value] of Object.entries({
      Categoria: 'Munck',
      Unidade: 'Ribeirão Preto',
      'Data de aquisição': '2024-06-01',
      'Valor de aquisição (R$)': v.value,
      'Valor residual (R$)': String(Number(v.value) * 0.25),
      'Vida útil em meses': '96',
      'Custo de capital anual (%)': '9.5',
    }))
      await ficha.getByLabel(label, { exact: true }).fill(value);
    await ficha.getByRole('button', { name: 'Salvar patrimônio' }).click();
    await expect(ficha.getByText(/Valor de aquisição \(R\$\): R\$/)).toBeVisible();
  }
  const month = new Date().toISOString().slice(0, 7) + '-01';
  const now = new Date().toISOString().slice(0, 10);
  for (const [i, v] of vehicles.entries()) {
    console.log('[preparar] despesas, abastecimentos e serviços ' + v.id);
    for (const [j, description] of ['Seguro mensal da frota', 'Filtros e lubrificação hidráulica'].entries()) {
      await page.getByTestId('nav-finance').click();
      await page.getByRole('button', { name: 'Registrar despesa', exact: true }).first().click();
      const d = page.getByRole('dialog');
      await d.getByTestId('field-assetId').selectOption(v.id);
      await d.getByTestId('field-amountMinor').fill(String(690 + i * 130 + j * 185));
      await d.getByTestId('field-description').fill(description);
      await d.getByTestId('field-occurredAt').fill(month);
      await d.getByRole('button', { name: /Confirmar/ }).click();
      await expect(d).toHaveCount(0);
    }
    for (let j = 0; j < 2; j++) {
      await page.getByTestId('nav-fuelings').click();
      await page.getByRole('button', { name: 'Novo abastecimento', exact: true }).first().click();
      const d = page.getByRole('dialog');
      await d.getByTestId('field-assetId').selectOption(v.id);
      await d.getByTestId('field-fuelType').selectOption('diesel-s10');
      await d.getByTestId('field-fullTank').selectOption('yes');
      for (const [key, value] of Object.entries({
        liters: String(135 + i * 10 + j * 12),
        unitPriceMinor: '5.92',
        odometer: String(Number(v.km) - 400 + j * 400),
        occurredAt: j === 0 ? month : now,
      }))
        await d.getByTestId('field-' + key).fill(value);
      await d.getByRole('button', { name: 'Registrar abastecimento', exact: true }).click();
      await expect(d).toHaveCount(0);
    }
    await page.getByTestId('nav-customers').click();
    await page.getByRole('button', { name: 'Novo cliente', exact: true }).first().click();
    let d = page.getByRole('dialog');
    await d.getByTestId('field-id').fill('CLI-' + i);
    await d
      .getByTestId('field-name')
      .fill(['Construtora Vale Verde', 'Metalúrgica Horizonte', 'Pré-Moldados Ribeirão'][i]);
    await d.getByRole('button', { name: 'Confirmar salvar' }).click();
    await expect(d).toHaveCount(0);
    await page.getByTestId('nav-service-orders').click();
    await page.getByRole('button', { name: 'Novo serviço', exact: true }).first().click();
    d = page.getByRole('dialog');
    for (const [key, value] of Object.entries({ customerId: 'CLI-' + i, assetId: v.id, billingMode: 'hour' }))
      await d.getByTestId('field-' + key).selectOption(value);
    await d
      .getByRole('textbox', { name: /^Serviço/ })
      .fill(
        ['Içamento de vigas pré-moldadas', 'Posicionamento de estruturas metálicas', 'Montagem de módulos de concreto'][
          i
        ],
      );
    for (const [key, value] of Object.entries({
      address: 'Distrito Industrial, Ribeirão Preto - SP',
      operator: ['Marcos Ferreira', 'Paulo Nascimento', 'Rafael Martins'][i],
      scheduledAt: now + 'T07:00',
      scheduledEnd: now + 'T17:00',
      rateMinor: String(370 + i * 60),
      estimatedUnits: '32',
    }))
      await d.getByTestId('field-' + key).fill(value);
    await d.getByRole('button', { name: 'Confirmar criar' }).click();
    await expect(d).toHaveCount(0);
    const row = page
      .locator('tbody tr')
      .filter({
        hasText: [
          'Içamento de vigas pré-moldadas',
          'Posicionamento de estruturas metálicas',
          'Montagem de módulos de concreto',
        ][i],
      });
    const open = () => row.getByRole('button', { name: /Ver detalhes/ }).click();
    for (const [action, confirmation] of [
      ['Autorizar OS', 'Confirmar autorizar os'],
      ['Iniciar OS', 'Confirmar iniciar os'],
    ]) {
      await open();
      await page.getByRole('button', { name: action, exact: true }).click();
      await page.getByRole('button', { name: confirmation, exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await open();
    await page.getByRole('button', { name: 'Concluir OS', exact: true }).click();
    d = page.getByRole('dialog');
    await d.getByTestId('field-workedHours').fill(String(30 + i * 4));
    await d.getByTestId('field-actualCostMinor').fill(String(320 + i * 90));
    await d.getByTestId('field-dueDate').fill(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
    await d.getByRole('button', { name: 'Confirmar concluir os' }).click();
    await expect(d).toHaveCount(0);
  }
  const future = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);
  for (const [i, v] of vehicles.entries()) {
    console.log('[preparar] manutenção, equipamentos e documentos ' + v.id);
    await page.getByTestId('nav-documents').click();
    await page.getByRole('button', { name: 'Novo documento', exact: true }).first().click();
    let d = page.getByRole('dialog');
    await d.getByTestId('field-assetId').selectOption(v.id);
    for (const [key, value] of Object.entries({
      id: 'CRLV-' + v.id,
      type: 'Licenciamento anual (CRLV)',
      number: String(2026000130 + i),
      expiresAt: future,
    }))
      await d.getByTestId('field-' + key).fill(value);
    await d.getByRole('button', { name: 'Confirmar salvar' }).click();
    await expect(d).toHaveCount(0);
    await page.getByTestId('nav-preventive-plans').click();
    await page.getByRole('button', { name: 'Novo plano preventivo', exact: true }).first().click();
    d = page.getByRole('dialog');
    await d.getByTestId('field-assetId').selectOption(v.id);
    await d.getByTestId('field-trigger-metric').selectOption('odometer');
    for (const [key, value] of Object.entries({
      name: 'Troca de óleo e filtros',
      'trigger.interval': '10000',
      'trigger.baseline': String(Number(v.km) - [9000, 9600, 10400][i]),
      'metadata.warningLead': '1500',
    }))
      await d.getByTestId('field-' + key.replaceAll('.', '-')).fill(value);
    await d.getByRole('button', { name: 'Criar plano', exact: true }).click();
    await expect(d).toHaveCount(0);
    await page.getByTestId('nav-work-orders').click();
    await page.getByRole('button', { name: 'Nova ordem de serviço', exact: true }).first().click();
    d = page.getByRole('dialog');
    await d.getByTestId('field-assetId').selectOption(v.id);
    await d.getByTestId('field-type').selectOption('corrective');
    await d
      .getByTestId('field-title')
      .fill(
        ['Inspeção do sistema hidráulico', 'Revisão do conjunto de freios', 'Verificação de mangueiras e conexões'][i],
      );
    await d.getByTestId('field-priority').selectOption(i === 1 ? 'high' : 'normal');
    await d.getByRole('button', { name: 'Criar ordem de serviço', exact: true }).click();
    await expect(d).toHaveCount(0);
    await page.getByTestId('nav-equipment').click();
    await page.getByRole('button', { name: 'Novo equipamento', exact: true }).first().click();
    d = page.getByRole('dialog');
    await d.getByTestId('field-assetId').selectOption(v.id);
    for (const [key, value] of Object.entries({
      id: 'EQ-' + v.id,
      name: ['Guindaste articulado 32 t.m', 'Guindaste articulado 20 t.m', 'Guindaste articulado 48 t.m'][i],
      serialNumber: 'GH-' + (202100 + i),
      manufacturer: 'Palfinger',
      model: ['PK 32000', 'PK 20000', 'PK 48000'][i],
      capacityKg: String([32000, 20000, 48000][i]),
      reachM: String([14, 10, 18][i]),
      hourmeter: v.hours,
      inspectionDue: future,
    }))
      await d.getByTestId('field-' + key).fill(value);
    await d.getByRole('button', { name: 'Confirmar salvar' }).click();
    await expect(d).toHaveCount(0);
    await page.getByTestId('nav-checklists').click();
    await page.getByRole('button', { name: 'Novo checklist', exact: true }).first().click();
    d = page.getByRole('dialog');
    await d.getByTestId('field-assetId').selectOption(v.id);
    await d.getByTestId('field-title').fill('Inspeção pré-operacional — ' + v.plate);
    await d.getByTestId('field-status').selectOption(i === 1 ? 'attention' : 'ok');
    await d.getByRole('button', { name: 'Confirmar salvar' }).click();
    await expect(d).toHaveCount(0);
  }
  await page.getByTestId('nav-inventory').click();
  for (const [sku, quantity] of [
    ['FILTRO-HID-32', '12'],
    ['OLEO-HID-46', '80'],
    ['MANGUEIRA-3-4', '16'],
  ]) {
    await page.getByRole('button', { name: 'Entrada de estoque', exact: true }).first().click();
    const d = page.getByRole('dialog');
    await d.getByTestId('field-sku').fill(sku);
    await d.getByTestId('field-quantity').fill(quantity);
    await d.getByRole('button', { name: /Confirmar/ }).click();
    await expect(d).toHaveCount(0);
  }
  await startGPS();
  console.log('[preparar] banco persistido');
});
async function planilhaCombustivel() {
  // Mesmo formato das planilhas do cliente: logotipo e título no topo, cabeçalho na linha 5, uma aba por mês.
  const w = new ExcelJS.Workbook();
  for (const [mes, linhas] of [
    [
      'AGOSTO',
      [
        ['POSTO PRIME 11', '2026-08-04', 80, 476],
        ['POSTO DA CIDADE', '2026-08-11', 62.4, 371.28],
        ['POSTO PRIME 11', '2026-08-19', 75.1, 446.85],
      ],
    ],
    [
      'SETEMBRO',
      [
        ['POSTO PRIME 11', '2026-09-02', 81.6, 485.52],
        ['POSTO DA CIDADE', '2026-09-15', 58.3, 346.89],
      ],
    ],
    [
      'OUTUBRO',
      [
        ['POSTO PRIME 11', '2026-10-02', 80, 473.6],
        ['POSTO DA CIDADE', '2026-10-03', 17.68, 104.66],
        ['POSTO PRIME 11', '2026-10-08', 85.83, 508.11],
      ],
    ],
  ]) {
    const s = w.addWorksheet(mes);
    s.addRow(['LOCA MUNCK']);
    s.addRow([]);
    s.addRow(['', 'CONTROLE DE COMBUSTÍVEL']);
    s.addRow([]);
    s.addRow(['DESPESA', 'DATA', 'LITROS', 'VALOR', 'OBSERVAÇÕES']);
    for (const [p, d, l, v] of linhas) s.addRow([p, new Date(d + 'T12:00:00'), l, v, '']);
  }
  return Buffer.from(await w.xlsx.writeBuffer());
}
test('gravar demonstração comercial e emitir relatórios', async ({ browser }, info) => {
  test.skip(process.env.FROTA_FILM !== '1', 'Gravação comercial opcional');
  test.setTimeout(240000);
  const ctx = await browser.newContext({
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1440, height: 900 },
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    recordVideo: { dir: info.outputDir, size: { width: 1440, height: 900 } },
  });
  await attachBackend(ctx);
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('artisys.frota.perfil', 'munck');
    } catch {}
    // Cursor visível na gravação: o vídeo do navegador não mostra o ponteiro do sistema.
    addEventListener('DOMContentLoaded', () => {
      const c = document.createElement('div');
      c.setAttribute('aria-hidden', 'true');
      c.style.cssText =
        'position:fixed;z-index:2147483647;left:-40px;top:-40px;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:50%;background:rgba(31,111,139,.28);border:2.5px solid #1f6f8b;pointer-events:none;transition:transform .12s ease';
      document.body.appendChild(c);
      addEventListener(
        'mousemove',
        (e) => {
          c.style.left = e.clientX + 'px';
          c.style.top = e.clientY + 'px';
        },
        true,
      );
      addEventListener(
        'mousedown',
        () => {
          c.style.transform = 'scale(.55)';
        },
        true,
      );
      addEventListener(
        'mouseup',
        () => {
          c.style.transform = 'scale(1)';
        },
        true,
      );
    });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(15000);
  const t0 = Date.now(),
    scenes = [];
  let cur = null;
  const at = () => (Date.now() - t0) / 1000;
  const begin = (caption) => {
    cur = { start: at(), caption };
    console.log('[cena] ' + caption);
  };
  const finish = () => {
    cur.end = at();
    scenes.push(cur);
    cur = null;
  };
  const pause = (ms) => page.waitForTimeout(ms);
  const point = async (loc) => {
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 20 });
    await pause(200);
  };
  const click = async (loc) => {
    await point(loc);
    await loc.click();
  };
  const go = async (id) => {
    const nav = page.getByTestId('nav-' + id);
    await click(nav);
    await expect(nav).toHaveClass(/on/);
    await expect(page.locator('main h1')).toBeVisible();
    await pause(500);
  };
  const save = async (button, filename) => {
    const event = page.waitForEvent('download', { timeout: 15000 });
    await button.click();
    const item = await event;
    await item.saveAs(info.outputPath(filename));
    console.log('[exportação] ' + filename);
  };
  const video = page.video();
  try {
    await page.goto('/');
    await page.getByTestId('username').fill('gestor');
    await page.getByTestId('password').fill('frota-qa-film-2026');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('nav-freights')).toHaveCount(0);
    // Preparação fora do vídeo final: mapa offline carregado antes da cena.
    await go('tracking');
    await expect(page.getByText('Servidor conectado', { exact: true })).toBeVisible();
    const mapPath = 'qa-artifacts/film-map/ribeirao-preto.pmtiles';
    await access(mapPath);
    await page.getByText('Mapa offline (.pmtiles)', { exact: true }).click();
    await page.getByLabel('Selecionar mapa local').setInputFiles(mapPath);
    await expect(page.getByText('Mapa offline (.pmtiles) · configurado', { exact: true })).toBeVisible();
    await expect(page.locator('.maplibregl-canvas')).toBeVisible();
    await page.getByText('Mapa offline (.pmtiles) · configurado', { exact: true }).click();
    // Nome de rua: endereço do Traccar ou, sem ele, a via do próprio mapa offline.
    await expect
      .poll(
        async () =>
          (await page.locator('.place-cell b').allInnerTexts()).filter((t) =>
            /\b(Rua|Avenida|Av\.|Rodovia|Alameda|Travessa|Estrada|Via|Praça)\b/i.test(t),
          ).length,
        { timeout: 20000 },
      )
      .toBeGreaterThan(0);
    const places = await page.locator('.place-cell').allInnerTexts();
    console.log('[GPS] localização exibida:', places.map((t) => t.replace(/\s+/g, ' ')).join(' | '));

    await go('overview');
    await expect(page.getByTestId('action-maintenanceDue')).toContainText('1');
    await page.mouse.move(700, 300);
    await pause(800);
    begin('Tudo o que precisa de atenção hoje, em uma tela');
    await pause(1200);
    await point(page.getByTestId('action-maintenanceDue'));
    await pause(2200);
    await point(page.getByTestId('action-commercialBalanceMinor'));
    await pause(2000);
    finish();

    await go('tracking');
    await page.locator('main h1').scrollIntoViewIfNeeded();
    begin('Onde cada caminhão está, com o endereço e não a coordenada');
    await point(page.locator('.place-cell').first());
    await pause(3200);
    await click(page.getByRole('button', { name: 'Mapa em tela cheia', exact: true }));
    await expect(page.locator('.map-expanded')).toBeVisible();
    await click(page.getByRole('button', { name: 'Centralizar posições', exact: true }));
    await pause(4500);
    await click(page.getByRole('button', { name: 'Sair da tela cheia', exact: true }));
    finish();

    begin('Histórico de trajetos e paradas, com o km rodado');
    await click(page.getByRole('button', { name: vehicles[0].plate, exact: true }));
    const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    await page.getByLabel('Até', { exact: true }).fill(local(new Date(Date.now() + 120000)));
    await click(page.getByRole('button', { name: 'Consultar trajeto', exact: true }));
    await expect(page.getByText(/\d+ posições ·/)).toBeVisible({ timeout: 15000 });
    await point(page.getByText(/\d+ posições ·/));
    await pause(2600);
    await click(page.getByRole('button', { name: 'Reproduzir', exact: true }));
    await click(page.getByRole('button', { name: 'Mapa em tela cheia', exact: true }));
    await click(page.getByRole('button', { name: 'Centralizar posições', exact: true }));
    await pause(4200);
    await click(page.getByRole('button', { name: 'Sair da tela cheia', exact: true }));
    finish();
    if (gpsError) throw gpsError;

    await go('fleet');
    begin('A ficha de cada caminhão: resultado, consumo e custo por km');
    await click(page.getByRole('button', { name: 'Ver detalhes de MUNCK-03' }));
    const ficha = page.getByRole('region', { name: 'Ficha do veículo' });
    await expect(ficha.getByRole('img', { name: 'Foto de FTR9D84' })).toBeVisible();
    await ficha.scrollIntoViewIfNeeded();
    await pause(3200);
    await click(ficha.getByRole('tab', { name: 'Revisões', exact: true }));
    await pause(2600);
    finish();

    await go('preventive-plans');
    begin('Troca de óleo avisada pelo km, antes de vencer');
    await point(page.locator('tbody tr').filter({ hasText: 'MUNCK-03' }).first());
    await pause(3600);
    finish();

    await go('service-orders');
    begin('Orçamento por hora, diária ou km, calculado na hora');
    await click(page.getByRole('button', { name: 'Novo serviço', exact: true }).first());
    const d = page.getByRole('dialog');
    await d.getByTestId('field-customerId').selectOption('CLI-1');
    await d.getByTestId('field-assetId').selectOption('MUNCK-02');
    await d.getByTestId('field-billingMode').selectOption('hour');
    await d.getByRole('textbox', { name: /^Serviço/ }).pressSequentially('Içamento de caixa d’água', { delay: 35 });
    await d.getByTestId('field-rateMinor').pressSequentially('380', { delay: 90 });
    await d.getByTestId('field-estimatedUnits').fill('');
    await d.getByTestId('field-estimatedUnits').pressSequentially('6', { delay: 90 });
    await point(d.locator('.live-total'));
    await pause(2600);
    page.once('dialog', (dialog) => dialog.accept());
    await click(page.getByRole('button', { name: 'Fechar formulário' }));
    await expect(page.locator('.drawer-overlay')).toHaveCount(0);
    finish();

    await go('fleet-import');
    begin('As planilhas que você já usa entram no sistema sem redigitar');
    await page.getByLabel(/O que você vai importar/).selectOption('fuelings');
    await page.getByLabel(/De qual caminhão é esta planilha/).selectOption('MUNCK-02');
    await page
      .locator('.drop-zone input[type=file]')
      .setInputFiles({
        name: 'CONTROLE DE COMBUSTIVEL - MUNCK 02.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: await planilhaCombustivel(),
      });
    await expect(page.locator('.import-summary')).toContainText('3 abas');
    await point(page.locator('.import-summary'));
    await pause(2800);
    await click(page.getByRole('button', { name: 'Conferir linhas' }));
    await pause(2600);
    finish();

    await go('receivables');
    begin('Quanto cada cliente deve e quando vence');
    await point(page.locator('tbody tr').first());
    await pause(3400);
    finish();

    await go('overview');
    const result = page.getByText('Resultado do mês por caminhão', { exact: true });
    await result.evaluate((el) => {
      const y = el.getBoundingClientRect().top + scrollY - 110;
      scrollTo({ top: y });
      document.scrollingElement.scrollTop = y;
      el.closest('main')?.scrollTo?.({ top: y });
    });
    await pause(400);
    begin('E o resultado do mês de cada caminhão');
    const box = await result.boundingBox();
    if (box) await page.mouse.move(box.x + 40, box.y + box.height + 60, { steps: 20 });
    await pause(3800);
    finish();

    // Exportações conferidas pelo workflow; ficam fora do vídeo final.
    await go('fleet');
    await page.getByRole('button', { name: 'Ver detalhes de MUNCK-01' }).click();
    const f1 = page.getByRole('region', { name: 'Ficha do veículo' });
    await f1.getByRole('tab', { name: 'Exportações', exact: true }).click();
    await save(f1.getByRole('button', { name: 'PDF executivo', exact: true }), 'Ficha-MUNCK-01.pdf');
    await save(f1.getByRole('button', { name: 'Excel analítico', exact: true }), 'Ficha-MUNCK-01.xlsx');
    await go('reports');
    const reports = page.getByRole('region', { name: 'Central de relatórios' });
    const catalog = reports.getByLabel('Tipo de relatório');
    for (const type of [
      'vehicle-profit',
      'financial-detail',
      'maintenance-history',
      'fuel-consumption',
      'commercial-margin',
    ]) {
      await catalog.selectOption(type);
      await reports.getByRole('button', { name: 'Gerar prévia', exact: true }).click();
      await expect(reports.locator('.reporting-preview')).toBeVisible();
      await save(reports.getByRole('button', { name: 'Baixar PDF', exact: true }), type + '.pdf');
      await save(reports.getByRole('button', { name: 'Baixar XLSX', exact: true }), type + '.xlsx');
    }
    await reports.getByRole('button', { name: 'Emissão de fichas', exact: true }).click();
    await save(reports.getByRole('button', { name: 'PDF executivo', exact: true }), 'Frota-consolidada.pdf');
    await save(reports.getByRole('button', { name: 'Excel analítico', exact: true }), 'Frota-consolidada.xlsx');
    await writeFile(info.outputPath('cenas.json'), JSON.stringify(scenes, null, 1));
    await writeFile(
      info.outputPath('CREDITOS.txt'),
      'Dados fictícios e fotografias de referência, redimensionadas.\n' +
        vehicles.map((v) => v.credit + ' — ' + v.source).join('\n') +
        '\nhttps://creativecommons.org/licenses/by-sa/4.0/\nhttps://creativecommons.org/publicdomain/zero/1.0/',
    );
  } finally {
    await ctx.close();
  }
  await video.saveAs(info.outputPath('ArtiSys-Frota-Completo.webm'));
});
