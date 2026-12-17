import test from 'node:test';
import assert from 'node:assert/strict';
import { readableRef, buildAlerts } from '../src/ux-performance.js';
test('alertas e textos não mostram UUID interno', () => {
  assert.equal(readableRef('commercial-cost:3d7b1e31-2084-47ed-ae56-b3156853f659'), 'Nº 3D7B1E');
  assert.equal(readableRef('Custo direto OS 3d7b1e31-2084-47ed-ae56-b3156853f659'), 'Custo direto OS Nº 3D7B1E');
  const [g] = buildAlerts({
    canFinance: true,
    payables: [
      {
        id: 'commercial-cost:3d7b1e31-2084-47ed-ae56-b3156853f659',
        description: 'Custo direto OS 3d7b1e31-2084-47ed-ae56-b3156853f659',
        balanceMinor: 100,
        dueDate: new Date(Date.now() + 86400000).toISOString(),
      },
    ],
  });
  assert.deepEqual(g.examples, ['Custo direto OS Nº 3D7B1E']);
});
