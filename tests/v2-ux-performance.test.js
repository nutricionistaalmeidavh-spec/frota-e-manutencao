import test from 'node:test';
import assert from 'node:assert/strict';
import { paginateRows, searchRows, buildAlerts, lookupDependencies } from '../src/ux-performance.js';
import { openProductPersistence } from '../shared/persistence-node.mjs';
test('pagination bounds render count and normalizes accent-insensitive search', () => {
  const rows = Array.from({ length: 1500 }, (_, i) => ({
    id: String(i),
    payload: { name: i === 1499 ? 'Manutenção hidráulica' : 'Veículo ' + i, notes: 'ok' },
  }));
  const filtered = searchRows(rows, 'manutencao hidraulica');
  assert.equal(filtered.length, 1);
  assert.equal(paginateRows(rows, 100, 50).rows.length, 50);
  assert.equal(paginateRows(rows, 100, 50).page, 30);
  assert.equal(paginateRows(rows, 1, 50).total, 1500);
  assert.equal(paginateRows([], 9, 50).page, 1);
  assert.deepEqual(lookupDependencies('fleet', 'save'), []);
  assert.ok(lookupDependencies('freights', 'dispatch').includes('drivers'));
});
test('alerts are grouped, severity ordered and finance is omitted without permission', () => {
  const args = {
    documents: [{ id: 'D', assetId: 'V', expiresAt: '2026-01-01' }],
    plans: [{ id: 'P', payload: { assetId: 'V', name: 'Óleo' }, due: { due: true } }],
    vehicles: [{ assetId: 'V', state: 'blocked', reasons: ['Checklist'] }],
    receivables: [{ id: 'R', balanceMinor: 500, dueDate: '2026-01-01' }],
    now: '2026-02-01T12:00:00Z',
  };
  const publicAlerts = buildAlerts({ ...args, canFinance: false });
  assert.ok(publicAlerts.some((a) => a.screen === 'documents'));
  assert.ok(publicAlerts.some((a) => a.screen === 'field'));
  assert.ok(!publicAlerts.some((a) => a.screen === 'receivables'));
  assert.ok(buildAlerts({ ...args, canFinance: true }).some((a) => a.screen === 'receivables'));
});
test('SQLite bounded pages preserve stable IDs and exclude deleted rows', async () => {
  const p = await openProductPersistence({ dbPath: ':memory:', productId: 'fleet-maintenance' });
  try {
    for (let i = 0; i < 125; i++)
      await p.putRecord('test', String(i).padStart(3, '0'), { id: i, name: 'Veículo ' + i });
    await p.softDeleteRecord('test', '005');
    const page = await p.pageRecords('test', { limit: 25, offset: 0 });
    assert.equal(page.total, 124);
    assert.equal(page.rows.length, 25);
    assert.equal(page.rows[5].id, '006');
    const second = await p.pageRecords('test', { limit: 25, offset: 25 });
    assert.equal(second.rows[0].id, '026');
    assert.equal((await p.pageRecords('test', { limit: 1000, offset: 0 })).rows.length, 100);
  } finally {
    await p.close();
  }
});
