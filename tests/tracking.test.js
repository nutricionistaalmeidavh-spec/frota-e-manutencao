import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrackingService, positionView, trackingRange, placeOf } from '../src/tracking.js';
import { createTraccarClient, validateTrackingConfig } from '../runtime/traccar-client.mjs';
test('GPS position rejects invalid coordinates and converts knots without changing the odometer', () => {
  assert.equal(positionView({ id: 1, deviceId: 3, valid: false, latitude: 0, longitude: 0 }), null);
  const p = positionView({
    id: 2,
    deviceId: 3,
    valid: true,
    latitude: -21.17,
    longitude: -47.81,
    speed: 10,
    fixTime: '2026-12-04T10:00:00Z',
    serverTime: '2026-12-04T10:01:00Z',
    attributes: { batteryLevel: 70 },
  });
  assert.equal(p.speedKmh, 18.52);
  assert.equal(p.battery, 70);
  assert.equal(p.delayed, true);
  assert.throws(() => trackingRange({ from: '2026-01-01', to: '2026-12-04' }), /31/);
});
test('local client refuses external API, does not expose bearer or follow redirects', async () => {
  assert.throws(() => validateTrackingConfig({ apiUrl: 'https://example.com/api', token: 'abc' }), /local/);
  const api = createTraccarClient({
    getConfig: async () => ({ apiUrl: 'http://127.0.0.1:8082/api', token: 'secret' }),
    fetchImpl: async (url, options) => {
      assert.equal(String(url), 'http://127.0.0.1:8082/api/devices');
      assert.equal(options.headers.Authorization, 'Bearer secret');
      assert.equal(options.redirect, 'error');
      return new Response(JSON.stringify([{ id: 1, uniqueId: 'private' }]), {
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal((await api.devices())[0].id, 1);
});
test('device association is unique, secrets are not in list, revoke retains history', async () => {
  const tables = new Map(),
    table = (k) => {
      if (!tables.has(k)) tables.set(k, new Map());
      return tables.get(k);
    };
  const persistence = {
    getRecord: async (k, id) => table(k).get(id) ?? null,
    listRecords: async (k) => [...table(k).values()],
    putRecord: async (k, id, payload, { expectedVersion } = {}) => {
      const old = table(k).get(id);
      assert.equal(expectedVersion, old?.version ?? 0);
      const row = { id, payload, version: (old?.version ?? 0) + 1 };
      table(k).set(id, row);
      return row;
    },
  };
  const vehicles = {
    get: async (id) => (id === 'V' ? { payload: { assetId: id, plate: 'ABC1D23' } } : null),
    list: async () => [{ payload: { assetId: 'V', plate: 'ABC1D23' } }],
    plates: async () => [{ assetId: 'V', plate: 'ABC1D23' }],
  };
  const devices = [];
  let n = 0;
  const api = {
    status: async () => ({ configured: true, online: true, publicUrl: 'https://gps.example.com' }),
    devices: async () => devices,
    positions: async () => [],
    createDevice: async (d) => {
      const x = { ...d, id: ++n };
      devices.push(x);
      return x;
    },
    updateDevice: async (id, changes) => {
      const d = devices.find((x) => x.id === id);
      Object.assign(d, changes);
      return d;
    },
  };
  const t = createTrackingService({ persistence, fleet: { vehicles }, api }),
    s = t.screens.tracking;
  const pair = await s.actions.link({ assetId: 'V' });
  assert.match(pair.identifier, /^[a-f0-9]{32}$/);
  assert.equal((await s.load()).rows[0].payload.assetId, 'V');
  assert.equal(JSON.stringify(await s.load()).includes(pair.identifier), false);
  await assert.rejects(() => s.actions.link({ assetId: 'V' }), /vinculad/);
  await s.actions.revoke({ assetId: 'V' });
  assert.equal(devices[0].disabled, true);
  assert.equal((await s.load()).rows[0].payload.active, false);
  const newPair = await s.actions.link({ assetId: 'V' });
  assert.notEqual(newPair.identifier, pair.identifier);
  assert.equal(devices.length, 1);
});

import { trackingPairingUrl } from '../src/tracking-pairing.js';
test('pairing QR encodes only HTTPS ingestion URL and the device id; no external renderer', () => {
  const id = 'a'.repeat(32),
    url = new URL(trackingPairingUrl({ serverUrl: 'https://gps.example.com', identifier: id }));
  assert.equal(url.origin, 'https://gps.example.com');
  assert.equal(url.searchParams.get('id'), id);
  assert.equal(url.searchParams.get('buffer'), 'true');
  assert.equal(url.searchParams.get('interval'), '60');
  for (const serverUrl of [
    'http://gps.example.com',
    'https://user:pass@gps.example.com',
    'https://gps.example.com/api',
    'https://gps.example.com/?token=x',
    '',
  ])
    assert.equal(trackingPairingUrl({ serverUrl, identifier: id }), null);
  assert.equal(trackingPairingUrl({ serverUrl: 'https://gps.example.com', identifier: 'invalid' }), null);
});

test('Traccar 6.18.1 reports filter by explicit geofence event types, not SQL wildcard', async () => {
  const events = [
    { id: 1, type: 'geofenceEnter', deviceId: 7, geofenceId: 3 },
    { id: 2, type: 'geofenceExit', deviceId: 7, geofenceId: 3 },
    { id: 3, type: 'deviceOnline', deviceId: 7 },
  ];
  const api = createTraccarClient({
    getConfig: async () => ({ token: 'qa' }),
    fetchImpl: async (url) => {
      assert.equal(url.pathname, '/api/reports/events');
      assert.deepEqual(url.searchParams.getAll('type'), ['geofenceEnter', 'geofenceExit']);
      return new Response(JSON.stringify(events.filter((e) => url.searchParams.getAll('type').includes(e.type))));
    },
  });
  const range = { from: '2026-12-04T10:00:00Z', to: '2026-12-04T11:00:00Z' };
  assert.deepEqual(
    (await api.events(7, range)).map((e) => e.id),
    [1, 2],
  );
  assert.deepEqual(
    (await api.recentEvents([7, 8], range)).map((e) => e.id),
    [1, 2],
  );
});

test('localização legível: endereço do Traccar, senão a cerca que contém o ponto', () => {
  const base = {
    valid: true,
    latitude: -21.17,
    longitude: -47.81,
    fixTime: new Date().toISOString(),
    deviceId: 1,
    id: 1,
  };
  assert.equal(
    placeOf(positionView({ ...base, address: 'Av. Presidente Kennedy, Ribeirão Preto' }), []),
    'Av. Presidente Kennedy, Ribeirão Preto',
  );
  const fence = { payload: { name: 'Obra Vale Verde', latitude: -21.1702, longitude: -47.8101, radius: 300 } };
  assert.equal(placeOf(positionView(base), [fence]), 'Obra Vale Verde');
  assert.equal(placeOf(positionView({ ...base, latitude: -21.3 }), [fence]), null);
});
