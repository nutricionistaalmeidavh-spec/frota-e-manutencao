import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createStandaloneHost } from '../runtime/host.mjs';
import { createTraccarClient } from '../runtime/traccar-client.mjs';
import { DEMO_VEHICLES, demoFrame, prepareDemo, sendDemoPosition } from './tracking-demo.mjs';

const base = 'http://127.0.0.1:8082/api';
const smoke = process.argv.includes('--smoke');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function eventually(fn, label) {
  for (let n = 0; n < 60; n++) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {}
    await wait(1000);
  }
  throw Error('Timeout: ' + label);
}
await eventually(
  async () => (await fetch(base + '/server', { signal: AbortSignal.timeout(3000) })).ok,
  'Traccar ready',
);
async function getToken() {
  if (smoke && process.env.GPS_TEST_TOKEN) return process.env.GPS_TEST_TOKEN;
  const password = randomUUID() + randomUUID(),
    email = 'qa-' + randomUUID() + '@example.invalid';
  const user = await fetch(base + '/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'QA administrator', email, password }),
  });
  assert.ok(user.ok, 'bootstrap Traccar HTTP ' + user.status);
  const session = await fetch(base + '/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, password }),
  });
  assert.ok(session.ok, 'Traccar login HTTP ' + session.status);
  const cookie = session.headers
    .getSetCookie()
    .map((x) => x.split(';')[0])
    .join('; ');
  const tokenResult = await fetch(base + '/session/token', {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ expiration: new Date(Date.now() + 86400000).toISOString() }),
  });
  assert.ok(tokenResult.ok, 'Traccar token HTTP ' + tokenResult.status);
  return tokenResult.text();
}
const token = await getToken(),
  password = randomUUID();
const api = createTraccarClient({
  getConfig: async () => ({ token, apiUrl: base, publicUrl: 'https://gps.example.invalid' }),
});
assert.equal((await api.status()).online, true);
if (smoke && process.env.GPS_TEST_TOKEN) await api.checkAccess();
const dir = await mkdtemp(join(tmpdir(), 'tracking-real-'));
const h = await createStandaloneHost({ dataDir: dir, trackingApi: api });
try {
  await h.backend.bootstrap({ username: 'qa', password });
  const login = await h.backend.login({ username: 'qa', password });
  const auth = { sessionId: login.session.id, token: login.token };
  const call = (screenId, action, input) => h.backend.action({ screenId, action, input, auth });
  const load = (screenId) => h.backend.load({ screenId, auth });
  if (smoke) {
    const assetId = 'WINDOWS-SMOKE';
    await call('fleet', 'save', { assetId, plate: 'DEM1A01', odometer: 1000 });
    const link = await call('tracking', 'link', { assetId });
    await sendDemoPosition(link.identifier, demoFrame(0)[0]);
    await eventually(
      async () => (await load('tracking')).rows.find((x) => x.payload.assetId === assetId)?.payload.position,
      'Windows service GPS ingest',
    );
    console.log('PASS: Windows service startup, API authentication and real OsmAnd ingestion');
  } else {
    const demo = await prepareDemo({ call, api });
    const [A, B] = DEMO_VEHICLES.map((v) => v.assetId),
      a = demo.links.get(A),
      b = demo.links.get(B);
    assert.notEqual(a.identifier, b.identifier);
    assert.equal(JSON.stringify(await load('tracking')).includes(a.identifier), false);
    const from = new Date(Date.now() - 600000).toISOString();
    await demo.sendFrame(0);
    const rows = async () => (await load('tracking')).rows.map((r) => r.payload);
    const byAsset = async (id) => (await rows()).find((r) => r.assetId === id);
    await eventually(async () => {
      const r = await rows();
      return r.length === 5 && r.every((x) => x.position);
    }, 'five real GPS devices');
    const initial = await byAsset(A);
    const center = demoFrame(5)[0];
    const fence = await call('tracking', 'geofence', {
      assetId: A,
      name: 'Obra fictícia - DEMO',
      latitude: center.latitude,
      longitude: center.longitude,
      radius: 60,
    });
    assert.ok(fence.payload.geofenceId);
    for (let tick = 1; tick <= 10; tick++) {
      await wait(2000);
      const now = Date.now();
      await demo.sendFrame(tick, now);
      const target = demoFrame(tick, now)[0];
      await eventually(
        async () => Math.abs((await byAsset(A))?.position?.longitude - target.longitude) < 0.000001,
        'persisted simulated GPS frame ' + tick,
      );
    }
    const final = await rows();
    assert.deepEqual(final.map((r) => r.assetId).sort(), DEMO_VEHICLES.map((v) => v.assetId).sort());
    assert.equal(final.filter((r) => r.state === 'moving').length, 2);
    assert.equal(final.filter((r) => r.state === 'stopped').length, 2);
    assert.equal(final.filter((r) => r.state === 'offline').length, 1);
    const moved = final.find((r) => r.assetId === A);
    assert.notEqual(moved.position.longitude, initial.position.longitude);
    assert.ok(Math.abs(moved.position.speedKmh - 45) < 0.2);
    assert.equal(moved.position.battery, 94);
    const range = { assetId: A, from, to: new Date(Date.now() + 1000).toISOString() };
    const rawEvents = await eventually(async () => {
      const events = await api.events(a.deviceId, range);
      return (
        ['geofenceEnter', 'geofenceExit'].every((type) =>
          events.some((e) => e.type === type && e.geofenceId === fence.payload.geofenceId),
        ) && events
      );
    }, 'Traccar native geofence enter and exit');
    console.log('PASS: native Traccar geofence events ' + rawEvents.map((e) => e.type).join(','));
    const history = await call('tracking', 'history', range);
    assert.ok(history.points.length >= 10, 'persisted GPS history');
    assert.ok(history.points.every((x) => x.deviceId === a.deviceId));
    assert.ok(
      history.events.some((e) => e.type === 'geofenceEnter' && e.geofenceId === fence.payload.geofenceId),
      'real geofence enter',
    );
    assert.ok(
      history.events.some((e) => e.type === 'geofenceExit' && e.geofenceId === fence.payload.geofenceId),
      'real geofence exit',
    );
    const recent = await load('tracking');
    for (const type of ['geofenceEnter', 'geofenceExit'])
      assert.ok(
        recent.recentEvents.some(
          (e) => e.assetId === A && e.type === type && e.geofenceId === fence.payload.geofenceId,
        ),
        'dashboard recent ' + type,
      );
    console.log('PASS: app history and dashboard geofence events');
    assert.ok((await call('tracking', 'export', range)).content.includes('latitude'));
    const before = (await api.devices()).length;
    await sendDemoPosition(randomUUID().replaceAll('-', ''), demoFrame(0)[0]).catch(() => {});
    assert.equal((await api.devices()).length, before, 'unknown device not registered');
    await call('tracking', 'revoke', { assetId: A });
    assert.equal((await api.devices()).find((x) => x.id === a.deviceId).disabled, true);
    const rotated = await call('tracking', 'link', { assetId: A });
    assert.equal(rotated.deviceId, a.deviceId);
    assert.notEqual(rotated.identifier, a.identifier);
    assert.equal((await byAsset(A)).position, null, 'old fix not displayed after identifier rotation');
    assert.equal((await load('fleet')).rows.find((x) => x.payload.assetId === A).payload.odometer, 1000);
    assert.ok((await call('tracking', 'history', range)).points.length > 0, 'history survived rotation');
    console.log(
      'PASS: real Traccar, five demo OsmAnd devices, moving/stopped/stale, PostgreSQL history, export, geofence enter/exit, unknown device, revoke, rotation, unchanged odometer',
    );
  }
} finally {
  await h.close();
  await rm(dir, { recursive: true, force: true });
}
