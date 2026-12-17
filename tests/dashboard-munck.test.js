import test from 'node:test';
import assert from 'node:assert/strict';
import { monthlyVehicleResults, trackingSummary } from '../src/dashboard.js';
test('monthly result uses canonical dated entries and excludes archived vehicles', () => {
  const vehicles = [
    { assetId: 'A', plate: 'AAA1A11' },
    { assetId: 'B', archivedAt: '2026-12-01' },
  ];
  const entry = (direction, amountMinor, occurredAt) => ({
    direction,
    amountMinor,
    occurredAt,
    allocation: { kind: 'vehicle', id: 'A' },
  });
  const result = monthlyVehicleResults({
    vehicles,
    entries: [
      entry('income', 20000, '2026-12-01'),
      entry('expense', 5000, '2026-12-04'),
      entry('expense', 8000, '2026-11-30'),
      entry('expense', 1000, null),
    ],
    now: new Date('2026-12-04T12:00:00Z'),
  });
  assert.equal(result.period, '2026-12');
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].marginMinor, 15000);
  assert.equal(result.rows[0].plate, 'AAA1A11');
});
test('tracking distinguishes unavailable and unconfigured from zero offline', () => {
  assert.equal(trackingSummary({ status: { configured: false } }).count, null);
  assert.equal(trackingSummary({ status: { configured: true, online: false } }).count, null);
  assert.equal(trackingSummary({ status: { online: true }, error: 'API failed' }).count, null);
  assert.equal(
    trackingSummary({
      status: { online: true },
      rows: [
        { payload: { active: true, state: 'offline' } },
        { payload: { active: true, state: 'missing' } },
        { payload: { active: true, state: 'moving' } },
        { payload: { active: false, state: 'revoked' } },
      ],
    }).count,
    2,
  );
});
