import test from 'node:test';
import assert from 'node:assert/strict';
import { correctMeter, gpsMeterSuggestion } from '../src/meter-history.js';
test('GPS sugere apenas hodômetro válido do dispositivo vinculado, nunca distância acumulada', async () => {
  const p = {
    getRecord: async () => ({ payload: { active: true, deviceId: 2, hardware: { protocol: 'teltonika' } } }),
  };
  const pos = {
    id: 3,
    deviceId: 2,
    valid: true,
    protocol: 'teltonika',
    fixTime: new Date().toISOString(),
    attributes: { totalDistance: 999999 },
  };
  const api = { devices: async () => [{ id: 2, positionId: 3 }], positions: async () => [pos] };
  assert.equal(await gpsMeterSuggestion(api, p, 'V'), null);
  pos.attributes.odometer = 12345678;
  assert.equal((await gpsMeterSuggestion(api, p, 'V')).value, 12345.68);
  pos.deviceId = 99;
  assert.equal(await gpsMeterSuggestion(api, p, 'V'), null);
});
test('correção do frete mantém valor financeiro e recusa leitura invertida', async () => {
  const row = {
    id: 'F',
    version: 3,
    payload: {
      vehicleAssetId: 'V',
      status: 'completed',
      departedAt: '2026-12-01',
      odometerStart: 100,
      odometerEnd: 150,
      priceMinor: 10000,
    },
  };
  const p = { getRecord: async () => row, putRecord: async (c, id, data) => data };
  const actor = { roles: ['admin'], username: 'admin' };
  const i = {
    assetId: 'V',
    source: 'freight-end',
    id: 'F',
    metric: 'odometer',
    expectedVersion: 3,
    reason: 'erro',
    value: 120,
  };
  const r = await correctMeter(p, i, actor);
  assert.equal(r.distanceKm, 20);
  assert.equal(r.priceMinor, 10000);
  await assert.rejects(correctMeter(p, { ...i, value: 99 }, actor), /inferior/);
  await assert.rejects(correctMeter(p, i, { roles: ['operator'] }), /administrador/);
});
