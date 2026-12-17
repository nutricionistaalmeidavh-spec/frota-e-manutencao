// Nome de rua e bairro a partir do mapa offline (.pmtiles) já usado no rastreamento.
// Dados do OpenStreetMap contidos no arquivo; nenhuma posição sai do computador.
import { PMTiles, FileSource } from 'pmtiles';
import Pbf from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';

const ROAD_LAYERS = ['roads', 'transportation_name', 'transportation'];
const PLACE_LAYERS = ['places', 'place'];
const NEIGHBOURHOOD = new Set(['neighbourhood', 'suburb', 'quarter', 'neighborhood', 'borough', 'macrohood']);
const CITY = new Set(['locality', 'city', 'town', 'village']);
const MAX_ROAD_METERS = 80,
  MAX_HOOD_METERS = 2500;

const nameOf = (p) => String(p?.['name:pt'] ?? p?.name ?? p?.['pgf:name'] ?? '').trim();

export function tileFor(lat, lon, z) {
  const n = 2 ** z,
    x = ((lon + 180) / 360) * n,
    r = (lat * Math.PI) / 180,
    y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return { z, x: Math.floor(x), y: Math.floor(y), fx: x - Math.floor(x), fy: y - Math.floor(y) };
}
export function metersPerTile(lat, z) {
  return (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
}

function segmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax,
    dy = by - ay,
    len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/* Escolhe a via nomeada mais próxima e o bairro mais próximo dentro de um ladrilho decodificado.
   Recebe objetos no formato de @mapbox/vector-tile (layers → feature(i) → loadGeometry/properties). */
export function nearestNames(tile, { fx, fy }, unitMeters) {
  let road = null,
    hood = null,
    city = null;
  for (const layerName of ROAD_LAYERS) {
    const layer = tile.layers?.[layerName];
    if (!layer) continue;
    const px = fx * layer.extent,
      py = fy * layer.extent;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i),
        name = nameOf(f.properties);
      if (!name || f.type !== 2) continue;
      for (const line of f.loadGeometry())
        for (let k = 1; k < line.length; k++) {
          const d =
            (segmentDistance(px, py, line[k - 1].x, line[k - 1].y, line[k].x, line[k].y) * unitMeters) / layer.extent;
          if (!road || d < road.d) road = { d, name };
        }
    }
  }
  for (const layerName of PLACE_LAYERS) {
    const layer = tile.layers?.[layerName];
    if (!layer) continue;
    const px = fx * layer.extent,
      py = fy * layer.extent;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i),
        p = f.properties,
        name = nameOf(p);
      if (!name || f.type !== 1) continue;
      const kind = String(p.kind ?? p.class ?? p.place ?? '');
      const pt = f.loadGeometry()[0]?.[0];
      if (!pt) continue;
      const d = (Math.hypot(px - pt.x, py - pt.y) * unitMeters) / layer.extent;
      if (NEIGHBOURHOOD.has(kind) && (!hood || d < hood.d)) hood = { d, name };
      if (CITY.has(kind) && (!city || d < city.d)) city = { d, name };
    }
  }
  const parts = [];
  if (road && road.d <= MAX_ROAD_METERS) parts.push(road.name);
  if (hood && hood.d <= MAX_HOOD_METERS) parts.push(hood.name);
  else if (city) parts.push(city.name);
  return parts.length ? parts.join(', ') : null;
}

export function createStreetLookup(file) {
  const archive = new PMTiles(new FileSource(file)),
    tiles = new Map(),
    answers = new Map();
  let zoom = null;
  async function zoomLevel() {
    if (zoom == null) {
      const h = await archive.getHeader();
      zoom = Math.min(14, h.maxZoom ?? 14);
    }
    return zoom;
  }
  async function tile(z, x, y) {
    const key = z + '/' + x + '/' + y;
    if (!tiles.has(key))
      tiles.set(
        key,
        archive
          .getZxy(z, x, y)
          .then((r) => (r?.data ? new VectorTile(new Pbf(new Uint8Array(r.data))) : null))
          .catch(() => null),
      );
    return tiles.get(key);
  }
  return async function lookup(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const key = lat.toFixed(4) + ',' + lon.toFixed(4);
    if (!answers.has(key))
      answers.set(
        key,
        (async () => {
          const z = await zoomLevel(),
            t = tileFor(lat, lon, z),
            vt = await tile(t.z, t.x, t.y);
          return vt ? nearestNames(vt, t, metersPerTile(lat, z)) : null;
        })().catch(() => null),
      );
    return answers.get(key);
  };
}
