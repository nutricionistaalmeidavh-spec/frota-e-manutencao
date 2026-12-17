import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePatrimony, patrimonyForPeriod, weightedMetrics } from '../src/dossier.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
test('TCO não inventa parâmetros; depreciação linear respeita residual', () => {
  const incomplete = patrimonyForPeriod({}, '2026-01-01', '2026-12-31');
  assert.equal(incomplete.depreciationMinor, null);
  const p = validatePatrimony({
    acquiredOn: '2026-01-01',
    acquisitionMinor: 10000000,
    residualMinor: 2000000,
    usefulLifeMonths: 48,
    capitalRatePercent: 0,
  });
  const result = patrimonyForPeriod(p, '2026-01-01', '2026-12-31');
  assert.equal(result.depreciationMinor, 2000000);
  assert.equal(result.bookValueMinor, 8000000);
  assert.equal(result.capitalCostMinor, 0);
  assert.throws(() => validatePatrimony({ ...p, residualMinor: 10000001 }), /residual/i);
});
test('médias são ponderadas e excluem denominadores ausentes', () => {
  const m = weightedMetrics([
    { distanceKm: 100, expenseMinor: 10000, cycleKm: 100, cycleLiters: 20 },
    { distanceKm: 300, expenseMinor: 60000, cycleKm: 300, cycleLiters: 100 },
    { distanceKm: null, expenseMinor: 999999, cycleKm: 0, cycleLiters: 0 },
  ]);
  assert.equal(m.costPerKmMinor, 175);
  assert.equal(m.kmPerLiter, 400 / 120);
  assert.equal(m.distanceSample, 2);
});
test('dossiê deriva custos da fonte canônica e não aceita números inventados', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dossier-'));
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    const p = h.presentation,
      call = (a, i) => p.action('reports', a, i);
    await p.action('fleet', 'save', { assetId: 'V', plate: 'ABC1D23' });
    await p.action('finance', 'addExpense', {
      id: 'E',
      assetId: 'V',
      amountMinor: 10000,
      description: 'Seguro',
      category: 'other',
      occurredAt: '2026-01-20',
    });
    await call('saveDossier', {
      assetId: 'V',
      patrimony: {
        acquiredOn: '2026-01-01',
        acquisitionMinor: 1000000,
        residualMinor: 0,
        usefulLifeMonths: 60,
        capitalRatePercent: 0,
      },
    });
    const d = await call('dossier', { assetId: 'V', from: '2026-01-01', to: '2026-01-31', expenseMinor: 1 });
    assert.equal(d.vehicles[0].metrics.expenseMinor, 10000);
    assert.equal(d.vehicles[0].metrics.economicTcoMinor, 26667);
    const a = await call('emitDossier', {
      assetId: 'V',
      from: '2026-01-01',
      to: '2026-01-31',
      format: 'pdf',
      mode: 'executive',
    });
    assert.equal(Buffer.from(a.contentBase64, 'base64').subarray(0, 4).toString(), '%PDF');
    assert.equal((await call('download', { id: a.id })).sha256, a.sha256);
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
});
