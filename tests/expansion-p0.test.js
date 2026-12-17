import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';

test('P0 abastecimentos atualizam leitura efetiva sem retroceder com registros históricos', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fleet-expansion-'));
  const host = await createStandaloneHost({ dataDir: dir });
  try {
    const p = host.presentation;
    await p.action('fleet', 'save', { assetId: 'M1', plate: 'ABC1D23', odometer: 1000, hourmeter: 12 });
    await p.action('preventive-plans', 'create', {
      id: 'OIL',
      assetId: 'M1',
      name: 'Óleo',
      trigger: { metric: 'odometer', interval: 100, baseline: 1000 },
    });
    await p.action('fuelings', 'create', {
      id: 'F1',
      assetId: 'M1',
      liters: 50,
      unitPriceMinor: 600,
      odometer: 1100,
      occurredAt: '2026-11-06T10:00:00Z',
    });
    assert.equal((await p.load('fleet')).rows[0].payload.odometer, 1100);
    assert.equal((await p.load('preventive-plans')).rows[0].due.due, true);
    await p.action('fuelings', 'create', {
      id: 'F0',
      assetId: 'M1',
      liters: 10,
      unitPriceMinor: 600,
      odometer: 900,
      occurredAt: '2026-10-01T10:00:00Z',
    });
    assert.equal((await p.load('readings')).rows[0].payload.odometer, 1100);
    await assert.rejects(
      () => p.action('readings', 'save', { assetId: 'M1', odometer: 1099, hourmeter: 12 }),
      /voltar|diminuir/,
    );
    assert.equal((await p.load('finance')).rows.filter((x) => x.payload.metadata?.fuelingId === 'F1').length, 1);
  } finally {
    await host.close();
    await rm(dir, { recursive: true, force: true });
  }
});
