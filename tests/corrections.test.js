import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { generateKeyPairSync, sign } from 'node:crypto';
import { checkSignature, signatureMessage } from '../electron/signature.mjs';
import { createStandaloneHost } from '../runtime/host.mjs';
import { dailyBackup } from '../runtime/supervisor.mjs';
import { validateRelay } from '../runtime/private-gps.mjs';
import { createWatch, signalState, eventBatches } from '../src/watch.js';
import { alarmText, telemetry } from '../src/hardware.js';
import { createTraccarClient } from '../runtime/traccar-client.mjs';

const credentials = { username: 'admin', password: 'test-frota-2026' };
async function setup(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'frota-audit-'));
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    await h.backend.bootstrap(credentials);
    const login = async (i) => {
      const r = await h.backend.login(i);
      return { sessionId: r.session.id, token: r.token };
    };
    const auth = await login(credentials);
    const call = (screenId, action, input) => h.backend.action({ screenId, action, input, auth });
    await fn({ dir, h, auth, call, login });
  } finally {
    await h.close();
    await rm(dir, { force: true, recursive: true });
  }
}

test('uso único, isolamento de tentativas e revogação de sessões', () =>
  setup(async ({ h, login, call, auth }) => {
    const op = { username: 'joao', password: 'password-123' };
    await call('settings', 'account', { op: 'create', role: 'operator', ...op });
    const other = await login(op);
    await assert.rejects(h.backend.load({ auth: other, screenId: 'finance' }), /permission/);
    assert.ok(!(await h.backend.describe({ auth: other })).navigation.some((n) => n.id === 'settings'));
    await call('settings', 'account', { op: 'toggle', username: op.username });
    await assert.rejects(h.backend.validate(other));
    for (let n = 0; n < 6; n++)
      await assert.rejects(h.backend.login({ username: 'admin', password: 'wrong' }, 'mobile:1'));
    await login(credentials);
    const { code } = await call('settings', 'account', { op: 'recovery', ...credentials });
    const reset = { ...credentials, code, password: 'changed-12345' };
    await h.backend.recover(reset);
    await assert.rejects(h.backend.recover(reset));
    await assert.rejects(h.backend.validate(auth));
    await login(reset);
  }));

test('estorno da leitura não perde valor do abastecimento, autoria ou km anterior', () =>
  setup(async ({ h, call, auth }) => {
    await assert.rejects(call('fleet', 'save', { assetId: 'V', plate: 'INVALIDA' }));
    await call('fleet', 'save', { assetId: 'V', plate: 'ABC1A33', odometer: 100000 });
    const input = {
      id: 'A',
      assetId: 'V',
      liters: 5,
      unitPriceMinor: 500,
      odometer: 1001000,
      occurredAt: new Date().toISOString(),
    };
    await assert.rejects(call('fuelings', 'create', input), /Salto/);
    await call('fuelings', 'create', { ...input, confirmJump: true });
    await call('fuelings', 'correct', { id: 'A', expectedVersion: 1, odometer: 100100, reason: 'Digitação' });
    const load = (screenId) => h.backend.load({ screenId, auth });
    assert.equal((await load('fleet')).rows[0].payload.odometer, 100100);
    assert.equal((await load('fuelings')).rows[0].payload.totalMinor, 2500);
    assert.ok((await load('settings')).audit.some((x) => x.action === 'correct' && x.username === 'admin'));
  }));

test('vigilância distingue perda real de GPS estacionado e preserva alarmes compostos', () => {
  const now = Date.now(),
    ago = (m) => new Date(now - m * 60000).toISOString();
  const link = { active: true, guardedAt: ago(10) },
    p = { fixTime: ago(7), motion: false, ignition: false, speedKmh: 0 };
  assert.equal(signalState(link, { lastUpdate: ago(1), status: 'online' }, p, now).parked, true);
  assert.equal(signalState(link, { lastUpdate: ago(6), status: 'offline' }, p, now).lossAt, ago(3));
  const msg = alarmText(telemetry({ attributes: { alarm: 'tow,powerCut,jamming,unknown' } }).alarm);
  for (const name of ['reboque', 'Alimentação', 'Interferência', 'unknown']) assert.ok(msg.includes(name));
});

test('lotes cobrem o dispositivo 120 e reprocessamento é idempotente', () =>
  setup(async ({ h }) => {
    const ids = Array.from({ length: 140 }, (_, i) => i + 1);
    const result = await eventBatches(ids, {}, async (x) => x);
    assert.deepEqual(result, ids);
    const p = { active: true, deviceId: 120, assetId: 'V', linkedAt: new Date(Date.now() - 10000).toISOString() };
    const event = {
      id: 44,
      type: 'alarm',
      attributes: { alarm: 'powerCut' },
      eventTime: new Date().toISOString(),
      deviceId: 120,
    };
    for (let i = 0; i < 2; i++) {
      const watch = createWatch(h.persistence, { watchEvents: async () => [event] });
      await watch.sync([{ payload: p }], true);
      assert.equal((await watch.list()).length, 1);
    }
  }));

test('backup diário idempotente e auditoria independente da restauração', () =>
  setup(async ({ h, dir, call }) => {
    const id = await dailyBackup(h, join(dir, 'backups'));
    await dailyBackup(h, join(dir, 'backups'));
    assert.equal((await h.recovery.listBackups()).length, 1);
    await assert.rejects(call('tracking', 'starter', { assetId: 'V', mode: 'inhibit', password: 'wrong' }));
    await h.recovery.restoreBackup(id);
    const log = await call('tracking', 'starterLog', { assetId: 'V' });
    assert.equal(log.length, 1);
    assert.equal(log[0].result, 'Recusado');
  }));

test('assinatura vincula versão e conteúdo, exige chave', () =>
  setup(async ({ dir }) => {
    const file = join(dir, 'test.bin');
    await writeFile(file, 'A');
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const info = {
      version: '1',
      artisysSignature: sign(null, await signatureMessage(file, '1'), privateKey).toString('base64'),
    };
    await checkSignature(file, info, publicKey);
    await assert.rejects(checkSignature(file, info, null));
    await assert.rejects(checkSignature(file, { ...info, version: '2' }, publicKey));
    await writeFile(file, 'B');
    await assert.rejects(checkSignature(file, info, publicKey));
  }));

test('encaminhamento recusa endereços públicos, curinga e loopback', () => {
  for (const address of ['0.0.0.0', '127.0.0.1', '8.8.8.8'])
    assert.throws(() => validateRelay({ address, peer: '10.1.2.1' }));
  assert.ok(validateRelay({ address: '10.1.2.2', peer: '10.1.2.1' }));
});

test('resposta negativa do equipamento não vira confirmação', async () => {
  const api = createTraccarClient({
    getConfig: async () => ({ token: 'test' }),
    approveStarter: async () => {},
    fetchImpl: async (url) => {
      if (url.pathname.endsWith('/server')) return Response.json({ version: '6.18.1' });
      if (url.pathname.endsWith('/types')) return Response.json([{ type: 'engineResume' }]);
      if (url.pathname.endsWith('/send')) return Response.json({ id: 2, deviceId: 1, type: 'engineResume' });
      return Response.json([
        {
          type: 'commandResult',
          deviceId: 1,
          eventTime: new Date().toISOString(),
          attributes: { result: 'DOUT1:IGNORED' },
        },
      ]);
    },
  });
  const ticket = await api.prepareStarter({ deviceId: 1, mode: 'release' });
  assert.equal((await api.sendStarter(ticket)).result, 'Recusado pelo equipamento');
});
