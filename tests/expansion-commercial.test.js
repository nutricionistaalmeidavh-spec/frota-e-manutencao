import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
test('OS comercial mantém equipamentos e recebíveis separados da manutenção', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fleet-commercial-'));
  const host = await createStandaloneHost({ dataDir: dir });
  try {
    const p = host.presentation,
      call = (screen, action, input) => p.action(screen, action, input);
    await call('fleet', 'save', { assetId: 'CAM', plate: 'ABC1D23', odometer: 1000 });
    await call('customers', 'save', { id: 'C1', name: 'Cliente' });
    await call('equipment', 'save', {
      id: 'M1',
      assetId: 'CAM',
      name: 'Guindaste',
      serialNumber: 'M123',
      hourmeter: 10,
    });
    await call('equipment', 'inspect', {
      id: 'M1',
      result: 'ok',
      performedAt: new Date(Date.now() - 86400000).toISOString(),
      inspectionDue: new Date(Date.now() + 86400000 * 365).toISOString(),
      inspector: 'Responsável',
      notes: 'Inspeção aprovada',
    });
    await call('service-orders', 'create', {
      id: 'S1',
      customerId: 'C1',
      assetId: 'CAM',
      equipmentId: 'M1',
      description: 'Içamento',
      address: 'Obra',
      scheduledAt: '2026-12-05T10:00:00Z',
      operator: 'Operador',
      priceMinor: 50000,
    });
    await call('service-orders', 'authorize', { id: 'S1' });
    await call('service-orders', 'start', { id: 'S1' });
    await call('service-orders', 'complete', {
      id: 'S1',
      workedHours: 4,
      actualCostMinor: 15000,
      dueDate: '2026-12-20T12:00:00Z',
    });
    const records = (await p.load('receivables')).rows;
    assert.equal(records.length, 1);
    assert.equal(records[0].payload.amountMinor, 50000);
    assert.equal(records[0].payload.marginMinor, 35000);
    await call('receivables', 'settle', { id: 'S1', amountMinor: 20000 });
    assert.equal((await p.load('receivables')).rows[0].payload.balanceMinor, 30000);
    await assert.rejects(() => call('receivables', 'settle', { id: 'S1', amountMinor: 30001 }), /saldo/i);
    await assert.rejects(() =>
      call('service-orders', 'complete', {
        id: 'S1',
        workedHours: 4,
        actualCostMinor: 0,
        dueDate: '2026-12-20T12:00:00Z',
      }),
    );
    assert.equal((await p.load('work-orders')).rows.length, 0);
  } finally {
    await host.close();
    await rm(dir, { recursive: true, force: true });
  }
});
