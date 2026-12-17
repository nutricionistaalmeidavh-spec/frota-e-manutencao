import test from 'node:test';
import assert from 'node:assert/strict';
import { createFleetVehicle, recordVehicleUsage } from '../src/index.js';
import { createMaintenancePlan, recordMaintenanceReading, maintenanceDueState } from '../shared/domain-maintenance.mjs';
test('medidores e manutenção preventiva preservam regras', () => {
  const v = createFleetVehicle({ assetId: 'v1', plate: 'abc1d23', odometer: 1000, hourmeter: 10 }),
    n = recordVehicleUsage(v, { odometer: 1100, hourmeter: 12, recordedAt: '2026-09-18' }),
    p = createMaintenancePlan({
      id: 'p1',
      assetId: 'v1',
      name: 'óleo',
      trigger: { metric: 'odometer', interval: 100, baseline: 1000 },
    }),
    due = maintenanceDueState(recordMaintenanceReading(p, { value: n.odometer }));
  assert.equal(n.plate, 'ABC1D23');
  assert.equal(due.due, true);
});
