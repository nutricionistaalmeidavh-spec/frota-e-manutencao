import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
test('historical import maps custom columns and is repeatable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fleet-import-'));
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    const p = h.presentation;
    await p.action('fleet', 'save', { assetId: 'V', plate: 'AAA1A11', odometer: 100 });
    const fuel = {
      kind: 'fuelings',
      csv: 'registro;veiculo;litros;preco;km;data\nF1;V;10;6,20;110;01/12/2026',
      mapping: { codigo: 'registro', veiculo: 'veiculo' },
    };
    assert.equal((await p.action('fleet-import', 'preview', fuel)).rows[0].status, 'ready');
    assert.equal((await p.load('fuelings')).rows.length, 0);
    assert.equal((await p.action('fleet-import', 'apply', fuel)).imported, 1);
    assert.equal((await p.action('fleet-import', 'apply', fuel)).imported, 0);
    const maintenance = {
      kind: 'maintenance',
      csv: 'codigo;veiculo;servico;data;custo;km\nM1;V;Troca de óleo;01/12/2026;100,00;110',
    };
    assert.equal((await p.action('fleet-import', 'apply', maintenance)).imported, 1);
    assert.equal((await p.load('work-orders')).rows[0].payload.status, 'completed');
    assert.equal((await p.load('finance')).rows.length, 2);
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
});
