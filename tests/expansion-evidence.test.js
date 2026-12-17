import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
test('service evidence is saved on its own order and invalid data is rejected', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fleet-evidence-'));
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    const p = h.presentation,
      call = (s, a, i) => p.action(s, a, i);
    await call('fleet', 'save', { assetId: 'V', plate: 'AAA1A11' });
    await call('customers', 'save', { id: 'C', name: 'Cliente' });
    await call('service-orders', 'create', {
      id: 'S',
      customerId: 'C',
      assetId: 'V',
      description: 'Içamento',
      address: 'Obra',
      operator: 'Operador',
      scheduledAt: '2026-12-05T10:00:00Z',
      priceMinor: 10000,
    });
    await call('service-orders', 'authorize', { id: 'S' });
    await call('service-orders', 'start', { id: 'S' });
    await assert.rejects(() =>
      call('service-orders', 'attach', { id: 'S', kind: 'photo', data: 'data:text/html;base64,AAAA' }),
    );
    const data =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
    await call('service-orders', 'attach', { id: 'S', kind: 'signature', data, signer: 'Cliente' });
    await call('service-orders', 'complete', {
      id: 'S',
      workedHours: 1,
      actualCostMinor: 0,
      dueDate: '2026-12-20T12:00:00Z',
    });
    assert.equal((await p.load('service-orders')).rows[0].payload.evidence[0].signer, 'Cliente');
    await assert.rejects(() => call('service-orders', 'attach', { id: 'S', kind: 'photo', data }));
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
});
