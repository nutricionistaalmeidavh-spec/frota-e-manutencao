import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneHost } from '../runtime/host.mjs';
import { commercialLicense } from '../runtime/commercial-license.mjs';
import { dailyBackup } from '../runtime/supervisor.mjs';

async function setup(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'p8-p10-'));
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    await h.backend.bootstrap({ username: 'admin', password: 'audit-123456' });
    const r = await h.backend.login({ username: 'admin', password: 'audit-123456' });
    const auth = { sessionId: r.session.id, token: r.token };
    const call = (screenId, action, input) => h.backend.action({ screenId, action, input, auth });
    await fn({ dir, h, call, auth });
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
}
test('alterar horímetro não congela quilometragem de abastecimento incorreto', () =>
  setup(async ({ h, call }) => {
    await call('fleet', 'save', { assetId: 'V', plate: 'ABC1D23', odometer: 100000 });
    await call('fuelings', 'create', {
      id: 'F',
      assetId: 'V',
      liters: 10,
      unitPriceMinor: 500,
      odometer: 200000,
      confirmJump: true,
      occurredAt: new Date().toISOString(),
    });
    await call('readings', 'save', { assetId: 'V', hourmeter: 50 });
    await call('fuelings', 'correct', { id: 'F', expectedVersion: 1, odometer: 100100, reason: 'Erro de digitação' });
    const row = await h.presentation.load('fleet');
    assert.equal(row.rows[0].payload.odometer, 100100);
    assert.equal(row.rows[0].payload.hourmeter, 50);
  }));
test('OS preventiva por km alimenta leitura canônica e OS por horas não vira km', () =>
  setup(async ({ h, call }) => {
    await call('fleet', 'save', { assetId: 'V', plate: 'ABC1D23', odometer: 1000, hourmeter: 10 });
    for (const [id, metric, baseline, meterReading] of [
      ['P1', 'odometer', 1000, 1200],
      ['P2', 'hourmeter', 10, 200],
    ]) {
      await call('preventive-plans', 'create', {
        id,
        assetId: 'V',
        name: id,
        trigger: { metric, baseline, interval: 100 },
      });
      await call('work-orders', 'create', {
        id: 'OS-' + id,
        assetId: 'V',
        title: id,
        type: 'preventive',
        sourceRef: id,
      });
      await call('work-orders', 'authorize', { id: 'OS-' + id, authorizedByPartyId: 'admin' });
      await call('work-orders', 'start', { id: 'OS-' + id, technicianPartyId: 'admin' });
      await call('work-orders', 'complete', { id: 'OS-' + id, meterReading });
    }
    const row = (await h.presentation.load('fleet')).rows[0].payload;
    assert.equal(row.odometer, 1200);
    assert.equal(row.hourmeter, 200);
  }));
test('histórico de gravação contém autor real, não o autor enviado pelo cliente', () =>
  setup(async ({ h, call }) => {
    await call('fleet', 'save', { assetId: 'V', plate: 'ABC1D23', actor: 'falso' });
    const [history] = await h.persistence.recordHistory('fleet.vehicles', 'V');
    assert.equal(history.actor.username, 'admin');
    assert.equal(history.actor.origin, 'local');
  }));
test('ativação rejeita resposta sem confirmação explícita de licença ativa', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'p9-license-'));
  try {
    const license = commercialLicense({
      required: true,
      root: dir,
      storage: {
        isEncryptionAvailable: () => true,
        encryptString: (s) => Buffer.from(s),
        decryptString: (b) => b.toString(),
      },
      fetchImpl: async () =>
        Response.json({ product: 'FROTA', accountEmail: 'test@example.com', licenseId: 'L', expiresAt: null }),
    });
    await assert.rejects(license.activate({ email: 'test@example.com', code: '123456' }), /Licença inválida/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test('cópia diária incompleta é reparada em nova tentativa', () =>
  setup(async ({ dir, h }) => {
    const backup = join(dir, 'backups'),
      id = 'daily-2026-12-17';
    await writeFile(join(backup, id + '.sqlite'), 'incomplete');
    await dailyBackup(h, backup, new Date('2026-12-17T12:00:00Z'));
    assert.notEqual((await readFile(join(backup, id + '.sqlite'))).toString(), 'incomplete');
    assert.equal((await h.recovery.listBackups()).length, 1);
  }));
