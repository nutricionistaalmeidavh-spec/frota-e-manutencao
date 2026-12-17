import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
test('um banco recebe os namespaces frota e manutencao e suporta backup', async () => {
  const d = await mkdtemp(join(tmpdir(), 'frota-'));
  let h;
  try {
    h = await createStandaloneHost({ dataDir: d });
    const state = await h.persistence.schemaState();
    assert.deepEqual(state.migrations, ['frota/001-initial.sql', 'manutencao/001-initial.sql']);
    await h.persistence.putRecord('fleet.vehicles', 'v1', { assetId: 'v1', plate: 'ABC1D23' }, { expectedVersion: 0 });
    const b = await h.recovery.createBackup({ id: 'ok' });
    await h.persistence.putRecord('fleet.vehicles', 'v1', { assetId: 'v1', plate: 'XYZ9Z99' }, { expectedVersion: 1 });
    await h.recovery.restoreBackup(b.id);
    assert.equal((await h.persistence.getRecord('fleet.vehicles', 'v1')).payload.plate, 'ABC1D23');
  } finally {
    await h?.close();
    await rm(d, { recursive: true, force: true });
  }
});
