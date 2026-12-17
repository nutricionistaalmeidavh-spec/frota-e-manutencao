import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
test('commercial job cannot start on vehicle in maintenance and maintenance cannot start during external job', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fleet-availability-'));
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
    await call('work-orders', 'create', { id: 'M', assetId: 'V', title: 'Reparo' });
    await call('work-orders', 'authorize', { id: 'M', authorizedByPartyId: 'A' });
    await call('work-orders', 'start', { id: 'M', technicianPartyId: 'T' });
    await assert.rejects(() => call('service-orders', 'start', { id: 'S' }), /indisponível/i);
    await call('work-orders', 'complete', { id: 'M' });
    await call('service-orders', 'start', { id: 'S' });
    await call('work-orders', 'create', { id: 'M2', assetId: 'V', title: 'Reparo' });
    await call('work-orders', 'authorize', { id: 'M2', authorizedByPartyId: 'A' });
    await assert.rejects(() => call('work-orders', 'start', { id: 'M2', technicianPartyId: 'T' }), /indisponível/i);
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
});
