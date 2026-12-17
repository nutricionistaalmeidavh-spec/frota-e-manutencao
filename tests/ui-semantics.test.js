import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cellTone,
  metricTone,
  interpolatePosition,
  canAnimateFix,
  normalizeBearing,
  moneySign,
  criticalRow,
} from '../web/ui-semantics.mjs';
test('semantic financial and operational tones do not confuse pending with realized income', () => {
  assert.equal(cellTone('direction', 'income'), 'good');
  assert.equal(cellTone('amountMinor', 120, { direction: 'expense' }), 'danger');
  assert.equal(cellTone('marginMinor', -10), 'danger');
  assert.equal(cellTone('marginMinor', 0), 'neutral');
  assert.equal(cellTone('status', 'pending'), 'warn');
  assert.equal(cellTone('due.state', 'overdue'), 'danger');
  assert.equal(cellTone('inspectionStatus', 'blocked'), 'danger');
  assert.equal(cellTone('status', 'cancelled'), 'neutral');
  assert.equal(cellTone('balanceMinor', 500, {}, 'payables'), 'warn');
  assert.equal(metricTone('commercialRevenueMinor', 100), 'good');
  assert.equal(metricTone('commercialBalanceMinor', 100), 'info');
  assert.equal(metricTone('expenseMinor', 100), 'danger');
});
test('GPS animation interpolates shortest route, never stale or unchanged fixes', () => {
  assert.deepEqual(interpolatePosition([179, 0], [-179, 2], 0.5), [180, 1]);
  assert.equal(normalizeBearing(360), 0);
  assert.equal(normalizeBearing(-1), null);
  assert.equal(normalizeBearing(null), null);
  const prev = { state: 'moving', position: { fixTime: '2026-12-04T12:00:00Z', longitude: 0, latitude: 0 } };
  const next = { state: 'moving', position: { fixTime: '2026-12-04T12:00:05Z', longitude: 0.001, latitude: 0 } };
  assert.equal(canAnimateFix(prev, next), true);
  assert.equal(canAnimateFix(prev, { ...next, state: 'offline' }), false);
  assert.equal(canAnimateFix(prev, prev), false);
  assert.equal(canAnimateFix(prev, { ...next, position: { ...next.position, longitude: 10 } }), false);
});

test('financial signs and critical rows retain meaning without color', () => {
  assert.equal(moneySign('amountMinor', 100, { direction: 'expense' }), '−');
  assert.equal(moneySign('revenueMinor', 100), '+');
  assert.equal(moneySign('marginMinor', -100), '');
  assert.equal(cellTone('balanceMinor', 100, {}, 'receivables'), 'info');
  assert.equal(criticalRow({ inspectionStatus: 'blocked' }), true);
  assert.equal(criticalRow({ dueDate: '2020-01-01', balanceMinor: 0 }), false);
});
