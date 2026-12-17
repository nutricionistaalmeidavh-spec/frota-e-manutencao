import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
import { fuelConsumption, vehicleEconomics, quoteMinimum } from '../src/analytics.js';
import { createFieldQueue } from '../web/field-queue.mjs';
async function fixture(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'frota-field-'));
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    await h.backend.bootstrap({ username: 'admin', password: 'strong-test-password' });
    const s = await h.backend.login({ username: 'admin', password: 'strong-test-password' });
    const auth = { sessionId: s.session.id, token: s.token };
    const call = (screenId, action, input) => h.backend.action({ screenId, action, input, auth });
    await fn(h, call, (screenId) => h.backend.load({ screenId, auth }));
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
}
test('consumption requires full-tank endpoints and includes partial fills', () => {
  const f = (id, km, l, full, day) => ({
    id,
    assetId: 'V',
    odometer: km,
    liters: l,
    fullTank: full,
    occurredAt: '2026-01-0' + day + 'T12:00:00Z',
  });
  const out = fuelConsumption([
    f('1', 1000, 50, true, 1),
    f('2', 1100, 20, false, 2),
    f('3', 1300, 40, true, 3),
    f('4', 1200, 15, true, 4),
  ]);
  assert.equal(out[0].kmPerLiter, null);
  assert.equal(out[1].kmPerLiter, null);
  assert.equal(out[2].traveledKm, 300);
  assert.equal(out[2].kmPerLiter, 5);
  assert.equal(out[3].kmPerLiter, null);
});
test('cost uses observed distance in the selected period; absent distance is unknown', () => {
  const vehicles = [
    { assetId: 'V', odometer: 100000 },
    { assetId: 'W', odometer: 200000 },
  ];
  const entries = [
    { direction: 'expense', amountMinor: 60000, occurredAt: '2026-01-15', allocation: { kind: 'vehicle', id: 'V' } },
  ];
  const measurements = [
    { assetId: 'V', odometer: 99000, occurredAt: '2026-01-01' },
    { assetId: 'V', odometer: 99300, occurredAt: '2026-01-31' },
  ];
  const r = vehicleEconomics({ vehicles, entries, measurements, from: '2026-01-01', to: '2026-01-31' });
  assert.equal(r[0].distanceKm, 300);
  assert.equal(r[0].costPerKmMinor, 200);
  assert.equal(r[1].costPerKmMinor, null);
  assert.equal(quoteMinimum({ costMinor: 80000, marginPercent: 20, units: 2 }).minimumTotalMinor, 100000);
});
test('field checklists snapshot their template and duplicate submission never duplicates rows', () =>
  fixture(async (h, call, load) => {
    await call('fleet', 'save', { assetId: 'V', plate: 'AAA1A11' });
    await call('field', 'saveTemplate', {
      id: 'T',
      title: 'Pré-uso',
      items: [{ id: 'brake', label: 'Freios', critical: true }],
    });
    const payload = {
      id: 'I',
      assetId: 'V',
      templateId: 'T',
      templateVersion: 1,
      answers: { brake: 'fail' },
      notes: 'Freio precisa revisão',
      capturedAt: '2026-01-01T12:00:00Z',
    };
    await call('field', 'submit', payload);
    await call('field', 'submit', payload);
    assert.equal((await load('checklists')).rows.filter((r) => r.id === 'I').length, 1);
    const f = await load('field');
    assert.equal(f.vehicles.find((v) => v.assetId === 'V').state, 'blocked');
    await assert.rejects(() => call('field', 'submit', { ...payload, notes: 'alterado' }), /identificador|conflito/i);
    await call('field', 'saveTemplate', {
      id: 'T',
      title: 'Pré-uso novo',
      items: [{ id: 'lights', label: 'Luzes', critical: true }],
      expectedVersion: 1,
    });
    assert.equal((await load('checklists')).rows.find((r) => r.id === 'I').payload.items[0].label, 'Freios');
  }));
test('outbox keeps failed entries, retries with the same id and isolates users', async () => {
  const map = new Map(),
    storage = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    };
  const q = createFieldQueue({ storage, scope: 'user-a' }),
    other = createFieldQueue({ storage, scope: 'user-b' });
  q.enqueue({ id: 'I', assetId: 'V' });
  assert.equal(other.list().length, 0);
  await q.flush(async () => {
    throw Error('offline');
  });
  assert.equal(q.list().length, 1);
  await q.flush(async (p) => {
    assert.equal(p.id, 'I');
  });
  assert.equal(q.list().length, 0);
});
test('completed freight becomes one receivable and financial income, supports partial settlement', () =>
  fixture(async (h, call, load) => {
    await call('fleet', 'save', { assetId: 'V', plate: 'AAA1A11', odometer: 1000 });
    await call('drivers', 'save', {
      partyId: 'D',
      licenseNumber: '123',
      licenseCategory: 'E',
      licenseExpiresAt: '2099-01-01',
    });
    await call('freights', 'create', {
      id: 'F',
      customerPartyId: 'C',
      origin: 'A',
      destination: 'B',
      cargoDescription: 'Carga',
      priceMinor: 20000,
    });
    await call('freights', 'dispatch', { id: 'F', vehicleAssetId: 'V', driverPartyId: 'D', odometerStart: 1000 });
    await call('freights', 'complete', { id: 'F', odometerEnd: 1200, dueDate: '2099-01-01' });
    const inc = (await load('finance')).rows.filter((r) => r.payload.id === 'freight-income:F');
    assert.equal(inc.length, 1);
    assert.equal(inc[0].payload.amountMinor, 20000);
    await call('freight-receivables', 'settle', { id: 'F', amountMinor: 5000 });
    assert.equal((await load('freight-receivables')).rows[0].payload.balanceMinor, 15000);
  }));
