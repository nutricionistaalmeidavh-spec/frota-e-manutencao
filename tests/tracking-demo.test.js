import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_VEHICLES, demoFrame, sendDemoPosition } from '../tooling/tracking-demo.mjs';
test('five fictitious vehicles have stable plates, moving/stopped/stale telemetry', () => {
  const now = Date.UTC(2026, 0, 1, 12),
    a = demoFrame(0, now),
    b = demoFrame(1, now + 2000);
  assert.equal(DEMO_VEHICLES.length, 5);
  assert.equal(new Set(DEMO_VEHICLES.map((x) => x.plate)).size, 5);
  assert.equal(a.length, 5);
  assert.equal(b.length, 4);
  assert.deepEqual(
    a.map((x) => x.speedKmh),
    [45, 0, 30, 0, 0],
  );
  assert.equal(a[4].timestamp, now - 300000);
  assert.notEqual(a[0].longitude, b[0].longitude);
  assert.equal(a[1].longitude, b[1].longitude);
  assert.ok(a.every((x) => x.latitude > -22 && x.latitude < -20 && x.longitude > -49 && x.longitude < -47));
});
test('OsmAnd packet converts speed to knots and sends only to loopback', async () => {
  const frame = demoFrame(0, Date.UTC(2026, 0, 1))[0];
  await sendDemoPosition('a'.repeat(32), frame, async (url, options) => {
    assert.equal(url.origin, 'http://127.0.0.1:5055');
    assert.equal(url.searchParams.get('id'), 'a'.repeat(32));
    assert.equal(Number(url.searchParams.get('speed')), 45 / 1.852);
    assert.equal(Number(url.searchParams.get('timestamp')), frame.timestamp / 1000);
    assert.equal(url.searchParams.get('demo'), 'true');
    assert.equal(options.redirect, 'error');
    return { ok: true };
  });
  await assert.rejects(
    sendDemoPosition('bad', frame, async () => {
      throw Error('must not send');
    }),
    /Identificador/,
  );
  await assert.rejects(
    sendDemoPosition('a'.repeat(32), frame, async () => ({ ok: false, status: 503 })),
    /503/,
  );
});
