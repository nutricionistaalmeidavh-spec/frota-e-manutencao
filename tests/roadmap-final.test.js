import test from 'node:test';
import assert from 'node:assert/strict';
import { signalState } from '../src/watch.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openJournal } from '../runtime/journal.mjs';

test('vigilância detecta perda quando não houve nenhum contato desde ativação', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  const state = signalState({ active: true, guardedAt: '2026-12-17T11:55:00Z', timeoutMinutes: 3 }, null, null, now);
  assert.equal(state.lossAt, '2026-12-17T11:58:00.000Z');
});
test('retomada do journal classifica comando interrompido como incerto e nunca como confirmado', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'journal-restart-'));
  try {
    const j = openJournal(dir);
    j.putRecord(
      '',
      'P',
      { id: 'P', result: 'Pendente de verificação', at: '2026-12-17T12:00:00Z' },
      { expectedVersion: 0 },
    );
    j.close();
    const reopened = openJournal(dir);
    reopened.reconcileInterrupted();
    assert.match(reopened.getRecord('', 'P').payload.result, /incerto/i);
    assert.equal(reopened.getRecord('', 'P').version, 2);
    reopened.reconcileInterrupted();
    assert.equal(reopened.getRecord('', 'P').version, 2);
    reopened.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

import { createWatch, alertSeverity } from '../src/watch.js';
test('busca de alertas respeita faixa, veículo, severidade e paginação', async () => {
  const records = [
    { id: '1', payload: { id: '1', assetId: 'V', at: '2026-12-17T10:00:00Z', alert: 'SOS' } },
    { id: '2', payload: { id: '2', assetId: 'V', at: '2026-12-17T11:00:00Z', alert: 'Bateria baixa' } },
    { id: '3', payload: { id: '3', assetId: 'W', at: '2026-12-17T11:00:00Z', alert: 'SOS' } },
  ];
  const w = createWatch({ listRecords: async () => records }, {});
  const params = { from: '2026-12-17', to: '2026-12-18', assetId: 'V', severity: 'critical' };
  assert.deepEqual(
    (await w.search(params)).rows.map((x) => x.id),
    ['1'],
  );
  assert.equal(alertSeverity({ alert: 'Movimento · SOS' }), 'critical');
  assert.equal((await w.search({ ...params, text: 'bateria' })).total, 0);
  await assert.rejects(w.search({ ...params, to: '2027-03-01' }), /31 dias/);
});

import { backupSettings } from '../runtime/backup-settings.mjs';
import { mkdir, realpath } from 'node:fs/promises';
test('destino externo é persistido e não aceita caminhos relativos nem subpastas do banco', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'frota-backup-config-'));
  try {
    const data = join(dir, 'data'),
      external = join(dir, 'external');
    await mkdir(data);
    await mkdir(external);
    await mkdir(join(data, '..internal'));
    const config = backupSettings(data, {});
    await assert.rejects(config.configure('relative'), /absoluta/);
    await assert.rejects(config.configure(data), /fora/);
    await assert.rejects(config.configure(join(data, '..internal')), /fora/);
    await config.configure(external);
    assert.equal(await backupSettings(data, {}).destination(), await realpath(external));
    await config.configure(null);
    assert.equal(await config.destination(), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

import { createStandaloneHost } from '../runtime/host.mjs';
test('obrigações e locações: fluxo completo, RBAC, baixa financeira e vínculo sem duplicação', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fleet-admin-'));
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    await h.backend.bootstrap({ username: 'admin', password: 'abc123456!' });
    const s = await h.backend.login({ username: 'admin', password: 'abc123456!' });
    const auth = { sessionId: s.session.id, token: s.token };
    const call = (screenId, action, input) => h.backend.action({ screenId, action, input, auth });
    const act = (action, input) => call('fleet-administration', action, input);
    const load = (screenId) => h.backend.load({ screenId, auth });
    await call('fleet', 'save', { assetId: 'V', plate: 'ABC1D23' });
    await call('customers', 'save', { id: 'C', name: 'Cliente' });
    await act('obligation', {
      id: 'O',
      assetId: 'V',
      type: 'ipva',
      reference: '2027',
      description: 'IPVA',
      amountMinor: 10000,
      occurredAt: '2026-12-17',
      dueDate: '2027-01-01',
    });
    const payable = (await load('payables')).rows.find((x) => x.id === 'obligation:O');
    assert.equal(payable.payload.balanceMinor, 10000);
    await call('payables', 'settle', { id: 'obligation:O', paymentId: 'PG', amountMinor: 10000 });
    assert.equal((await load('fleet-administration')).obligations[0].payload.paidMinor, 10000);
    await assert.rejects(
      act('obligationStatus', { id: 'O', expectedVersion: 1, status: 'cancelled', reason: 'erro' }),
      /pagamentos/,
    );
    const rental = {
      id: 'R',
      assetId: 'V',
      customerId: 'C',
      from: '2026-12-17',
      to: '2026-12-20',
      rateMinor: 20000,
      unit: 'dia',
    };
    await act('rental', rental);
    await assert.rejects(act('rental', { ...rental, id: 'RR' }), /locação/);
    await act('rentalStatus', {
      id: 'R',
      expectedVersion: 1,
      operation: 'renew',
      at: '2026-12-22',
      reason: 'prorrogado',
    });
    await act('measurement', {
      id: 'M',
      rentalId: 'R',
      from: '2026-12-17',
      to: '2026-12-20',
      dueDate: '2026-12-22',
      quantity: 4,
    });
    await assert.rejects(
      act('measurement', {
        id: 'M2',
        rentalId: 'R',
        from: '2026-12-20',
        to: '2026-12-21',
        dueDate: '2026-12-22',
        quantity: 2,
      }),
      /medido/,
    );
    await act('receive', { id: 'M', expectedVersion: 1, paymentId: 'PG2', amountMinor: 30000, paidAt: '2026-12-20' });
    await assert.rejects(
      act('receive', { id: 'M', expectedVersion: 2, paymentId: 'PG3', amountMinor: 60000, paidAt: '2026-12-20' }),
      /saldo/,
    );
    await act('rentalStatus', {
      id: 'R',
      expectedVersion: 2,
      operation: 'return',
      at: '2026-12-21',
      reason: 'entregue',
    });
    const revenue = (await load('finance')).rows.find((r) => r.id === 'rental:M');
    assert.equal(revenue.payload.amountMinor, 80000);
    assert.equal(revenue.payload.balanceMinor, 50000);
    await call('settings', 'account', { op: 'create', username: 'viewer', role: 'viewer', password: 'abc123456!' });
    const v = await h.backend.login({ username: 'viewer', password: 'abc123456!' });
    await assert.rejects(
      h.backend.load({ screenId: 'fleet-administration', auth: { sessionId: v.session.id, token: v.token } }),
    );
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
});

import { telemetryMetrics } from '../src/telemetry-metrics.js';
test('telemetria não contabiliza lacunas ou troca de dispositivo como marcha lenta', () => {
  const p = (minute, properties) => ({
    deviceId: 1,
    fixTime: new Date(minute * 60000).toISOString(),
    speedKmh: 0,
    motion: false,
    ignition: true,
    ...properties,
  });
  const r = telemetryMetrics([
    p(0),
    p(1),
    p(2, { speedKmh: 20, motion: true }),
    p(3, { speedKmh: 20, motion: true }),
    p(20),
    p(21, { deviceId: 2 }),
  ]);
  assert.equal(r.idleMs, 60000);
  assert.equal(r.movingMs, 60000);
  assert.equal(r.unknownMs, 19 * 60000);
});

import { classifyIPv4 } from '../runtime/diagnostics.mjs';
test('diagnóstico WAN classifica CGNAT, NAT privado e candidato público sem prometer acesso', () => {
  assert.equal(classifyIPv4('100.64.10.1'), 'cgnat');
  assert.equal(classifyIPv4('100.127.0.1'), 'cgnat');
  assert.equal(classifyIPv4('192.168.1.1'), 'private');
  assert.equal(classifyIPv4('1.1.1.1'), 'public-candidate');
  assert.equal(classifyIPv4('999.0.0.1'), 'invalid');
});

import { dailyBackup } from '../runtime/supervisor.mjs';
import { restoreCoordinated } from '../runtime/restore-set.mjs';
import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
test('restauração de conjunto valida hashes, preserva auditoria e reverte GPS se SQLite falhar', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'frota-restore-set-')),
    backupDir = join(dir, 'backups');
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    await h.persistence.putRecord('qa.sentinel', 'A', { value: 'before' });
    const gpsBackup = async (_, id) => {
      const name = id + '-gps.dump';
      await writeFile(join(backupDir, name), 'before-gps');
      await writeFile(join(backupDir, name + '.sha256'), createHash('sha256').update('before-gps').digest('hex'));
      return name;
    };
    const id = await dailyBackup(h, backupDir, new Date(), { gpsBackup });
    await h.persistence.putRecord('qa.sentinel', 'A', { value: 'after' }, { expectedVersion: 1 });
    let gpsData = 'after-gps';
    const gps = {
      validate: async () => true,
      capture: async (path) => writeFile(path, gpsData),
      restore: async (path) => {
        gpsData = await readFile(path, 'utf8');
      },
    };
    const fake = {
      recovery: {
        ...h.recovery,
        restoreBackup: async (id) => {
          if (id.startsWith('recovery-')) throw Error('simulated failure');
          return h.recovery.restoreBackup(id);
        },
      },
    };
    await assert.rejects(
      restoreCoordinated({ sourceDir: backupDir, id, backupDir, host: fake, gps, confirm: id }),
      /cancelada/,
    );
    assert.equal(gpsData, 'after-gps');
    await restoreCoordinated({ sourceDir: backupDir, id, backupDir, host: h, gps, confirm: id });
    assert.equal(gpsData, 'before-gps');
    assert.equal((await h.persistence.getRecord('qa.sentinel', 'A')).payload.value, 'before');
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
});

import { optionalAlertWebhook } from '../runtime/alert-webhook.mjs';
test('webhook opcional envia apenas alertas críticos e não envia coordenadas nem credenciais', async () => {
  assert.equal(optionalAlertWebhook({}), null);
  assert.throws(() => optionalAlertWebhook({ FROTA_ALERT_WEBHOOK_URL: 'http://example.com' }), /HTTPS/);
  const calls = [];
  const send = optionalAlertWebhook(
    { FROTA_ALERT_WEBHOOK_URL: 'http://127.0.0.1:8789', FROTA_ALERT_WEBHOOK_SECRET: 'test' },
    async (url, options) => {
      calls.push(options);
      return Response.json({});
    },
  );
  await send({ id: 'x', severity: 'warning' });
  await send({ id: 'y', severity: 'critical', assetId: 'V', alert: 'SOS', latitude: 1, longitude: 2 });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].headers['x-frota-signature']);
  assert.equal(JSON.parse(calls[0].body).latitude, undefined);
});
test('motorista vê só a viagem atribuída e não recebe valores financeiros', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'frota-driver-'));
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    await h.backend.bootstrap({ username: 'admin', password: 'abc123456!' });
    const admin = await h.backend.login({ username: 'admin', password: 'abc123456!' });
    const auth = { sessionId: admin.session.id, token: admin.token };
    const call = (screenId, action, input) => h.backend.action({ screenId, action, input, auth });
    await call('settings', 'account', { op: 'create', username: 'driver', role: 'driver', password: 'abc123456!' });
    const driver = await h.backend.login({ username: 'driver', password: 'abc123456!' });
    const da = { sessionId: driver.session.id, token: driver.token };
    await call('drivers', 'save', {
      partyId: 'D',
      licenseNumber: 'TEST',
      licenseCategory: 'C',
      licenseExpiresAt: '2030-01-01',
    });
    const users = (await h.backend.load({ screenId: 'settings', auth })).accounts;
    await call('settings', 'assignDriver', {
      userId: users.find((u) => u.username === 'driver').id,
      driverPartyId: 'D',
    });
    for (const [id, driverPartyId] of [
      ['A', 'D'],
      ['B', 'OTHER'],
    ])
      await h.persistence.putRecord('freight.orders', id, {
        id,
        driverPartyId,
        vehicleAssetId: 'V',
        origin: 'A',
        destination: 'B',
        status: 'in-transit',
        priceMinor: 999999,
        statusEvents: [],
      });
    const rows = (await h.backend.load({ screenId: 'driver-workspace', auth: da })).rows;
    assert.deepEqual(
      rows.map((r) => r.id),
      ['A'],
    );
    assert.equal(rows[0].priceMinor, undefined);
    await assert.rejects(h.backend.load({ screenId: 'freights', auth: da }));
    await assert.rejects(
      h.backend.action({
        screenId: 'driver-workspace',
        action: 'event',
        auth: da,
        input: { id: 'B', expectedVersion: 1, status: 'delivered' },
      }),
    );
    await h.backend.action({
      screenId: 'driver-workspace',
      action: 'event',
      auth: da,
      input: { id: 'A', expectedVersion: 1, status: 'delivered' },
    });
    assert.equal((await h.persistence.getRecord('freight.orders', 'A')).payload.statusEvents[0].status, 'delivered');
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
});

import { positionForLink } from '../src/tracking.js';
test('primeiro GPS atrasado é aceito; posição de vínculo anterior não reaparece após rotação', () => {
  const linkedAt = '2026-12-17T12:00:00.500Z';
  const link = { deviceId: 42, linkedAt };
  const buffered = { deviceId: 42, fixTime: '2026-12-17T11:55:00.000Z', serverTime: '2026-12-17T12:00:01.000Z' };
  assert.equal(positionForLink(buffered, link), buffered);
  assert.equal(positionForLink({ ...buffered, serverTime: '2026-12-17T11:59:00.000Z' }, link), null);
  const rotated = { ...link, periods: [{ deviceId: 42, linkedAt: '2026-12-16T12:00:00.000Z' }] };
  assert.equal(positionForLink(buffered, rotated), null);
  const valid = { ...buffered, fixTime: '2026-12-17T12:00:01.000Z' };
  assert.equal(positionForLink(valid, rotated), valid);
});
