import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrackingService } from '../src/tracking.js';
import { hardwareProfile, warning, ports } from '../src/hardware.js';
import { createSecurityService } from '../src/security.js';
import { createTraccarClient } from '../runtime/traccar-client.mjs';
import { readFile } from 'node:fs/promises';
const hardware = { imei: '490154203237518', manufacturer: 'Teltonika', model: 'FMB920', protocol: 'teltonika' };
const password = 'local-fixture-only';
const req = { assetId: 'V', deviceId: 1, plate: 'ABC1D23', mode: 'inhibit', password };
async function setup() {
  const tables = new Map();
  const table = (k) => {
    if (!tables.has(k)) tables.set(k, new Map());
    return tables.get(k);
  };
  const persistence = {
    getRecord: async (k, id) => table(k).get(id) ?? null,
    listRecords: async (k) => [...table(k).values()],
    putRecord: async (k, id, payload, { expectedVersion } = {}) => {
      const old = table(k).get(id);
      assert.equal(expectedVersion, old?.version ?? 0);
      const row = { id, payload, version: (old?.version ?? 0) + 1 };
      table(k).set(id, row);
      return row;
    },
  };
  const security = createSecurityService(persistence);
  const actor = await security.bootstrapUser({ id: 'admin1', username: 'a', password });
  const vehicle = { payload: { assetId: 'V', plate: req.plate } };
  const vehicles = { get: async () => vehicle, list: async () => [vehicle], plates: async () => [vehicle.payload] };
  const now = new Date().toISOString();
  const pos = {
    id: 5,
    deviceId: 1,
    valid: true,
    latitude: 0,
    longitude: 0,
    protocol: 'teltonika',
    speed: 0,
    fixTime: now,
    serverTime: now,
    attributes: { ignition: false, motion: false, battery: 3.8, power: 12 },
  };
  const list = [],
    sent = [];
  const api = {
    status: async () => ({ online: true }),
    devices: async () => list,
    positions: async () => [pos],
    createDevice: async (d) => {
      list.push({ ...d, id: 1, positionId: 5, lastUpdate: now, status: 'online' });
      return list[0];
    },
    prepareStarter: async (i) => i,
    sendStarter: async (i) => sent.push(i),
  };
  const screen = createTrackingService({ persistence, fleet: { vehicles }, api, security }).screens.tracking;
  const a = screen.actions;
  await a.link({ assetId: 'V', hardware });
  pos.fixTime = pos.serverTime = list[0].lastUpdate = new Date().toISOString();
  return { a, screen, api, list, pos, sent, context: { actor }, tables };
}
test('IMEI, protocolos e duplicidade, sem identificador exposto', async () => {
  assert.equal(hardwareProfile({ ...hardware, protocol: 'gt06' }).ending, '7518');
  for (const change of [
    { imei: '490154203237517' },
    { imei: '000000000000000' },
    { protocol: 'constructor' },
    { model: '' },
  ])
    assert.throws(() => hardwareProfile({ ...hardware, ...change }));
  const { a, screen } = await setup();
  await assert.rejects(a.link({ assetId: 'W', hardware }), /IMEI/);
  assert.ok(!JSON.stringify(await screen.load()).includes(hardware.imei));
  const ps = await readFile('scripts/tracking-service.ps1', 'utf8');
  for (const [name, port] of Object.entries(ports)) {
    assert.ok(ps.includes(name + ".port'>" + port + '<'));
    assert.ok(ps.includes(name + ".address'>127.0.0.1<"));
  }
  assert.match(ps, /api\/protocols\//);
  assert.doesNotMatch(ps, /UPDATE tc_protocols|ALTER TABLE tc_commands_queue/);
  assert.match(ps, /limitCommands=\$true/);
});
test('vigilância, ignição, tensão e perda de sinal', async () => {
  const { a, screen, pos, list } = await setup();
  await a.guard({ ...req, enabled: true });
  pos.fixTime = pos.serverTime = new Date().toISOString();
  pos.attributes.motion = true;
  const read = async () => (await screen.load()).rows[0].payload;
  const p = await read();
  assert.match(p.alert, /Movimento/);
  assert.equal(p.position.voltage, 12);
  assert.equal(p.position.batteryVolts, 3.8);
  assert.equal(p.position.ignition, false);
  assert.equal(warning({}, { ...p.position, speedKmh: 9 }, true), 'Possível reboque');
  list[0].status = 'offline';
  assert.equal((await read()).alert, null);
  assert.equal((await read()).state, 'offline');
});
test('nega operador, senha incorreta e placa errada, registra sem segredos', async () => {
  const { a, context, sent } = await setup();
  await assert.rejects(a.starter(req, { actor: { roles: ['operator'] } }));
  await assert.rejects(a.starter({ ...req, password: 'bad' }, context));
  await assert.rejects(a.starter({ ...req, plate: 'X' }, context));
  const log = await a.starterLog(req, context);
  assert.equal(log.length, 3);
  assert.ok(!JSON.stringify(log).includes(password));
  assert.equal(sent.length, 0);
});
test('revalida movimento, identificação e conexão antes de enviar', async () => {
  const { a, api, pos, list, context, sent } = await setup();
  for (const modify of [
    () => (pos.speed = 3),
    () => (pos.attributes.ignition = true),
    () => delete pos.attributes.motion,
    () => (pos.fixTime = '2000-01-01'),
    () => (list[0].status = 'offline'),
    () => (list[0].uniqueId = 'another'),
  ]) {
    const before = structuredClone([pos, list[0]]);
    api.prepareStarter = async () => {
      modify();
      return {};
    };
    await assert.rejects(a.starter(req, context), /parado/);
    Object.assign(pos, before[0]);
    Object.assign(list[0], before[1]);
  }
  assert.equal(sent.length, 0);
});
for (const mode of ['release', 'inhibit'])
  test('autorização e intervalo mínimo para ' + mode, async () => {
    const { a, context, sent, tables } = await setup();
    const result = await a.starter({ ...req, mode }, context);
    assert.match(result.result, /pendente/);
    await assert.rejects(a.starter(req, context), /Aguarde/);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].mode, mode);
    assert.ok(![...tables.keys()].some((k) => k.startsWith('security-sessions')));
  });
test('cliente aceita apenas ticket de uso único e rejeita HTTP 202', async () => {
  const calls = [];
  const api = createTraccarClient({
    getConfig: async () => ({ token: 'test' }),
    approveStarter: async () => {},
    fetchImpl: async (url) => {
      calls.push(url.pathname);
      if (url.pathname === '/api/server') return Response.json({ version: '6.18.1' });
      if (url.pathname === '/api/commands/types') return Response.json([{ type: 'engineResume' }]);
      return Response.json({}, { status: 202 });
    },
  });
  await assert.rejects(api.prepareStarter(req));
  const t = await api.prepareStarter({ ...req, mode: 'release' });
  await assert.rejects(api.sendStarter(t), /imediata/);
  await assert.rejects(api.sendStarter(t), /expirada/);
  assert.equal(calls.filter((x) => x.endsWith('/send')).length, 1);
});

test('baixa presencial exige autenticação e permite trocar o FMB920 sem comando remoto', async () => {
  const { a, context, api, tables, sent } = await setup();
  api.updateDevice = async () => ({});
  tables.set(
    'tracking.starter-log',
    new Map([
      [
        'old',
        {
          id: 'old',
          version: 1,
          payload: {
            action: 'inhibit',
            assetId: 'V',
            deviceId: 1,
            result: 'Pendente de verificação',
            at: '2000-01-01T00:00:00Z',
          },
        },
      ],
    ]),
  );
  await assert.rejects(a.revoke(req), /Libere/);
  const form = { ...req, reason: 'Laudo 1', technician: 'Técnico' };
  await assert.rejects(a.manualRelease({ ...form, password: 'incorrect' }, context));
  await a.manualRelease(form, context);
  assert.equal((await a.revoke(req)).revoked, true);
  assert.equal(sent.length, 0);
  assert.equal((await a.starterLog(req, context))[0].technician, 'Técnico');
});

test('histórico respeita a janela de cada vínculo e exclui o intervalo sem dispositivo', async () => {
  const { a, api, tables } = await setup();
  const link = tables.get('tracking.links').get('V').payload;
  link.periods = [{ deviceId: 9, linkedAt: '2026-01-02T00:00:00.000Z', revokedAt: '2026-01-03T00:00:00.000Z' }];
  link.linkedAt = '2026-01-04T00:00:00.000Z';
  const requests = [];
  api.history = async (id, range) => {
    requests.push([id, range.from.slice(0, 10), range.to.slice(0, 10)]);
    return [{ deviceId: id, id, latitude: 1, longitude: 2, fixTime: range.from, valid: true }];
  };
  api.trips = api.stops = api.events = async () => [];
  const result = await a.history({ assetId: 'V', from: '2026-01-01', to: '2026-01-05' });
  assert.deepEqual(requests, [
    [9, '2026-01-02', '2026-01-03'],
    [1, '2026-01-04', '2026-01-05'],
  ]);
  assert.deepEqual(
    result.points.map((p) => p.deviceId),
    [9, 1],
  );
});
