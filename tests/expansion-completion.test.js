import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
test('equipment plans and hourly service billing share the existing database', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'frota-completion-'));
  const host = await createStandaloneHost({ dataDir: dir });
  try {
    const p = host.presentation,
      call = (s, a, i) => p.action(s, a, i);
    await call('fleet', 'save', { assetId: 'V', plate: 'AAA1A11' });
    await call('customers', 'save', { id: 'C', name: 'Cliente' });
    await call('equipment', 'save', { id: 'E', assetId: 'V', name: 'Munck', serialNumber: '1', hourmeter: 10 });
    await call('equipment-plans', 'save', {
      id: 'P',
      equipmentId: 'E',
      name: 'Óleo hidráulico',
      metric: 'hourmeter',
      interval: 10,
    });
    await call('equipment', 'save', { id: 'E', hourmeter: 20 });
    assert.equal((await p.load('equipment-plans')).rows[0].payload.due, true);
    await call('equipment-plans', 'perform', { id: 'P', notes: 'Óleo substituído', costMinor: 1000 });
    assert.equal((await p.load('equipment-plans')).rows[0].payload.due, false);
    await call('equipment', 'inspect', {
      id: 'E',
      result: 'ok',
      performedAt: new Date(Date.now() - 86400000).toISOString(),
      inspectionDue: new Date(Date.now() + 86400000 * 365).toISOString(),
      inspector: 'Responsável',
      notes: 'Inspeção aprovada',
    });
    await call('service-orders', 'create', {
      id: 'S',
      customerId: 'C',
      assetId: 'V',
      equipmentId: 'E',
      description: 'Içamento',
      address: 'Obra',
      operator: 'Operador',
      scheduledAt: '2026-12-05T10:00:00Z',
      billingMode: 'hour',
      rateMinor: 10000,
      estimatedUnits: 2,
    });
    await call('service-orders', 'authorize', { id: 'S' });
    await call('service-orders', 'start', { id: 'S' });
    await call('service-orders', 'complete', {
      id: 'S',
      workedHours: 3,
      actualCostMinor: 5000,
      dueDate: '2026-12-20T12:00:00Z',
    });
    assert.equal((await p.load('receivables')).rows[0].payload.amountMinor, 30000);
    const finance = (await p.load('finance')).rows.map((r) => r.payload);
    assert.equal(finance.filter((x) => x.id === 'commercial-income:S').length, 1);
    assert.equal(finance.filter((x) => x.id === 'commercial-cost:S').length, 1);
    const csv = await call('reports', 'csv', { type: 'commercial-margin' });
    assert.match(csv.content, /S,V,C/);
  } finally {
    await host.close();
    await rm(dir, { recursive: true, force: true });
  }
});
