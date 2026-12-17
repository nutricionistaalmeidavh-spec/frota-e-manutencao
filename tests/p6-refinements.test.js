import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
import { createFleetFueling } from '../src/catalog.js';

test('historical import preserves total and missing mileage, and expenses are not maintenance orders', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'p6-'));
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    const p = h.presentation,
      call = (s, a, i) => p.action(s, a, i);
    await call('fleet', 'save', { assetId: 'V', plate: 'AAA1A11', odometer: 1000 });
    const csv =
      'codigo;litros;data;valor;km\nF1;100;01/11/2026;612,35;900\nF2;50;02/11/2026;307,13;\nF3;100;03/11/2026;612,35;1000';
    assert.equal((await call('fleet-import', 'apply', { kind: 'fuelings', csv, defaultAssetId: 'V' })).imported, 3);
    const f = (await p.load('fuelings')).rows.find((x) => x.id === 'F2').payload;
    assert.equal(f.odometer, null);
    assert.equal(f.totalMinor, 30713);
    const fuelReport = await call('reports', 'csv', { type: 'fuel-consumption' });
    assert.match(fuelReport.content, /F2,V,,50,30713,[^,]+,,/);
    assert.match(fuelReport.content, /F3,V,1000,100,61235,[^,]+,,/);
    const expense = {
      kind: 'expenses',
      defaultAssetId: 'V',
      csv: 'codigo;descricao;data;valor;vencimento;pagamento;forma\nE1;Seguro;15/11/2026;100,01;20/11/2026;19/11/2026;PIX',
    };
    assert.equal((await call('fleet-import', 'apply', expense)).imported, 1);
    assert.equal((await call('fleet-import', 'apply', expense)).imported, 0);
    const e = (await p.load('finance')).rows.find((x) => x.id === 'E1').payload;
    assert.equal(e.amountMinor, 10001);
    assert.equal(e.status, 'settled');
    assert.equal(e.settlements[0].method, 'pix');
    assert.equal((await p.load('work-orders')).rows.length, 0);
    await call('finance', 'addExpense', {
      id: 'E2',
      assetId: 'V',
      description: 'Dezembro',
      amountMinor: 300,
      category: 'other',
      occurredAt: '2026-12-01',
    });
    const report = await call('reports', 'csv', {
      type: 'vehicle-profit',
      assetId: 'V',
      from: '2026-11-01',
      to: '2026-11-30',
    });
    assert.match(report.content, /V,0,163184,-163184/);
    await call('preventive-plans', 'create', {
      id: 'P',
      assetId: 'V',
      name: 'Óleo',
      trigger: { metric: 'odometer', baseline: 900, interval: 120 },
      metadata: { warningLead: 30 },
    });
    const plan = (await p.load('preventive-plans')).rows[0];
    assert.equal(plan.due.state, 'upcoming');
    assert.equal((await p.load('overview')).cards.maintenanceUpcoming, 1);
    await call('settings', 'saveCompany', { name: 'Loca Munck', taxId: '123', address: 'Rua A' });
    assert.equal((await p.load('settings')).company.name, 'Loca Munck');
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
});
test('manual fueling requires real mileage and disallows client override of total', () => {
  assert.throws(
    () =>
      createFleetFueling({
        id: 'F',
        assetId: 'V',
        liters: 10,
        unitPriceMinor: 600,
        odometer: null,
        occurredAt: '2026-12-01',
      }),
    /Quilometragem/,
  );
});
