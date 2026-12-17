import test from 'node:test';
import assert from 'node:assert/strict';
import { nearestNames, tileFor, metersPerTile } from '../web/reverse-geocode.mjs';
const layer = (features) => ({ extent: 4096, length: features.length, feature: (i) => features[i] });
const line = (name, pts, extra = {}) => ({
  type: 2,
  properties: { name, ...extra },
  loadGeometry: () => [pts.map(([x, y]) => ({ x, y }))],
});
const place = (name, kind, [x, y]) => ({ type: 1, properties: { name, kind }, loadGeometry: () => [[{ x, y }]] });
test('nome da rua mais próxima e do bairro a partir do mapa offline', () => {
  const tile = {
    layers: {
      roads: layer([
        line('Avenida Presidente Kennedy', [
          [0, 2000],
          [4096, 2000],
        ]),
        line('Rua Distante', [
          [0, 100],
          [4096, 100],
        ]),
        line('', [
          [0, 2048],
          [4096, 2048],
        ]),
      ]),
      places: layer([
        place('Distrito Industrial', 'neighbourhood', [2100, 2100]),
        place('Ribeirão Preto', 'locality', [3000, 3000]),
      ]),
    },
  };
  // ponto no meio do ladrilho, a ~48 unidades da avenida (~11 m num ladrilho z14 de ~3,6 km)
  assert.equal(nearestNames(tile, { fx: 0.5, fy: 0.5 }, 3600), 'Avenida Presidente Kennedy, Distrito Industrial');
});
test('sem via nomeada por perto, usa só o bairro ou a cidade', () => {
  const tile = {
    layers: {
      roads: layer([
        line('Rua Longe', [
          [0, 0],
          [4096, 0],
        ]),
      ]),
      places: layer([place('Ribeirão Preto', 'locality', [2048, 2048])]),
    },
  };
  assert.equal(nearestNames(tile, { fx: 0.5, fy: 0.5 }, 3600), 'Ribeirão Preto');
});
test('ladrilho e escala corretos para Ribeirão Preto', () => {
  const t = tileFor(-21.17, -47.81, 14);
  assert.deepEqual([t.x, t.y], [6016, 9178]);
  assert.ok(Math.abs(metersPerTile(-21.17, 14) - 2281) < 5);
});
