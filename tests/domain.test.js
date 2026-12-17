import test from 'node:test';
import assert from 'node:assert/strict';
import { createMaintenancePlan, maintenanceDueState } from '../shared/domain-maintenance.mjs';
test('plano por medidor vence ao atingir o intervalo', () => {
  const plan = createMaintenancePlan({
    id: 'p1',
    assetId: 'v1',
    name: 'óleo',
    trigger: { metric: 'odometer', interval: 100, baseline: 1000 },
  });
  assert.deepEqual(
    [1099, 1100].map((currentReading) => maintenanceDueState({ ...plan, currentReading }).due),
    [false, true],
  );
});
