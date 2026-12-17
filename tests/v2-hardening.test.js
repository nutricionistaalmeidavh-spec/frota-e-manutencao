import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
async function fixture(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'frota-v2-'));
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    await h.backend.bootstrap({ username: 'admin', password: 'strong-test-password' });
    const l = await h.backend.login({ username: 'admin', password: 'strong-test-password' });
    const auth = { sessionId: l.session.id, token: l.token };
    await fn(h, (screenId, action, input) => h.backend.action({ screenId, action, input, auth }), dir);
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
}
test('archive retains historical vehicle; admin purge requires exact confirmation and no dependencies', () =>
  fixture(async (h, call) => {
    await call('fleet', 'save', { assetId: 'V', plate: 'AAA1A11' });
    await call('fleet', 'save', { assetId: 'W', plate: 'BBB1B22' });
    await call('finance', 'addExpense', { id: 'D', assetId: 'V', amountMinor: 100, description: 'Teste' });
    await call('fleet', 'remove', { id: 'V' });
    assert.ok((await h.persistence.getRecord('fleet.vehicles', 'V')).payload.archivedAt);
    await assert.rejects(() => call('fleet', 'purge', { id: 'V', confirmation: 'V' }), /vínculo/i);
    await assert.rejects(() => call('fleet', 'purge', { id: 'W', confirmation: 'errado' }), /confirma/i);
    await call('fleet', 'purge', { id: 'W', confirmation: 'W' });
    assert.equal(await h.persistence.getRecord('fleet.vehicles', 'W', { includeDeleted: true }), null);
    assert.deepEqual(await h.persistence.recordHistory('fleet.vehicles', 'W'), []);
  }));
test('backup rejects traversal and corrupted restore leaves active database intact', () =>
  fixture(async (h, call, dir) => {
    await call('fleet', 'save', { assetId: 'V', plate: 'AAA1A11' });
    await assert.rejects(() => h.recovery.createBackup({ id: '../escape' }), /inválido/i);
    await writeFile(join(dir, 'backups', 'corrupt.sqlite'), 'not a database');
    await assert.rejects(() => h.recovery.restoreBackup('corrupt'));
    assert.equal((await h.persistence.getRecord('fleet.vehicles', 'V')).payload.plate, 'AAA1A11');
  }));
test('disabled account cannot use an existing session', () =>
  fixture(async (h, call) => {
    const [u] = await h.persistence.listRecords('security-users:fleet-maintenance');
    await h.persistence.putRecord(
      'security-users:fleet-maintenance',
      u.id,
      { ...u.payload, active: false },
      { expectedVersion: u.version },
    );
    await assert.rejects(() => call('fleet', 'save', { assetId: 'V', plate: 'AAA1A11' }), /authentication/i);
  }));
test('only admin can permanently delete and archived vehicle cannot start new service', () =>
  fixture(async (h, call) => {
    await call('fleet', 'save', { assetId: 'V', plate: 'AAA1A11' });
    await call('fleet', 'remove', { id: 'V' });
    await assert.rejects(() => call('work-orders', 'create', { id: 'M', assetId: 'V', title: 'Reparo' }), /arquivado/i);
    await call('fleet', 'reactivate', { id: 'V' });
    assert.equal((await h.persistence.getRecord('fleet.vehicles', 'V')).payload.archivedAt, null);
    const [u] = await h.persistence.listRecords('security-users:fleet-maintenance');
    await h.persistence.putRecord(
      'security-users:fleet-maintenance',
      u.id,
      { ...u.payload, roles: ['fleet-manager'] },
      { expectedVersion: u.version },
    );
    await assert.rejects(() => call('fleet', 'purge', { id: 'V', confirmation: 'V' }), /permission denied/i);
  }));
test('expired equipment inspection blocks start', () =>
  fixture(async (h, call) => {
    await call('fleet', 'save', { assetId: 'V', plate: 'AAA1A11' });
    await call('customers', 'save', { id: 'C', name: 'Cliente' });
    await call('equipment', 'save', { id: 'E', assetId: 'V', name: 'Munck', serialNumber: 'S1' });
    await call('service-orders', 'create', {
      id: 'S',
      customerId: 'C',
      assetId: 'V',
      equipmentId: 'E',
      description: 'Içamento',
      address: 'Obra',
      operator: 'Operador',
      scheduledAt: new Date().toISOString(),
      priceMinor: 10000,
    });
    await call('service-orders', 'authorize', { id: 'S' });
    await assert.rejects(() => call('service-orders', 'start', { id: 'S' }), /inspeção/i);
    await call('equipment', 'inspect', {
      id: 'E',
      result: 'ok',
      performedAt: new Date(Date.now() - 86400000 * 2).toISOString(),
      inspectionDue: new Date(Date.now() - 86400000).toISOString(),
      inspector: 'Responsável',
      notes: 'Teste',
    });
    await assert.rejects(() => call('service-orders', 'start', { id: 'S' }), /vencida/i);
  }));
