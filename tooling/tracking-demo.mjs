// Development/QA only. No production imports or external GPS endpoints.
export const DEMO_VEHICLES = Object.freeze(
  [
    {
      assetId: 'DEMO-MUNCK-01',
      plate: 'DEM1A01',
      speedKmh: 45,
      latitude: -21.1701,
      longitude: -47.8108,
      bearing: 90,
      battery: 94,
    },
    {
      assetId: 'DEMO-MUNCK-02',
      plate: 'DEM1A02',
      speedKmh: 0,
      latitude: -21.1772,
      longitude: -47.8129,
      bearing: 0,
      battery: 82,
    },
    {
      assetId: 'DEMO-MUNCK-03',
      plate: 'DEM1A03',
      speedKmh: 30,
      latitude: -21.1653,
      longitude: -47.8166,
      bearing: 270,
      battery: 73,
    },
    {
      assetId: 'DEMO-MUNCK-04',
      plate: 'DEM1A04',
      speedKmh: 0,
      latitude: -21.1738,
      longitude: -47.8042,
      bearing: 0,
      battery: 100,
    },
    {
      assetId: 'DEMO-MUNCK-05',
      plate: 'DEM1A05',
      speedKmh: 0,
      latitude: -21.1821,
      longitude: -47.8098,
      bearing: 0,
      battery: 19,
    },
  ].map(Object.freeze),
);
export function demoFrame(tick, now = Date.now()) {
  if (!Number.isSafeInteger(tick) || tick < 0 || !Number.isFinite(now)) throw Error('Quadro GPS inválido.');
  // 2 seconds per frame; bounce along a short illustrative corridor.
  const phase = tick % 80,
    step = phase <= 40 ? phase : 80 - phase;
  return DEMO_VEHICLES.filter((_, i) => i !== 4 || tick === 0).map((v, i) => {
    const direction = v.bearing === 270 ? -1 : 1;
    const distance = (v.speedKmh / 3.6) * 2 * step;
    return {
      ...v,
      longitude: v.longitude + (direction * distance) / (111320 * Math.cos((v.latitude * Math.PI) / 180)),
      bearing: v.speedKmh && phase > 40 ? (v.bearing + 180) % 360 : v.bearing,
      timestamp: Math.floor((now - (i === 4 ? 300000 : 0)) / 1000) * 1000,
    };
  });
}
export async function sendDemoPosition(identifier, point, fetchImpl = fetch) {
  if (!/^[a-f0-9]{32}$/.test(identifier)) throw Error('Identificador de demonstração inválido.');
  const url = new URL('http://127.0.0.1:5055/');
  url.search = new URLSearchParams({
    id: identifier,
    lat: String(point.latitude),
    lon: String(point.longitude),
    timestamp: String(point.timestamp / 1000),
    speed: String(point.speedKmh / 1.852),
    bearing: String(point.bearing),
    batt: String(point.battery),
    valid: 'true',
    demo: 'true',
  }).toString();
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(5000), redirect: 'error' });
  if (!res.ok) throw Error('GPS de demonstração recusado (HTTP ' + res.status + ').');
}
export async function prepareDemo({ call, api }) {
  // Fail closed: never seed a real fleet or a previously populated Traccar.
  if ((await api.devices()).length) throw Error('Use uma instância Traccar descartável e vazia.');
  const links = new Map();
  for (const v of DEMO_VEHICLES) {
    await call('fleet', 'save', {
      assetId: v.assetId,
      plate: v.plate,
      manufacturer: 'Demonstração',
      model: 'Caminhão Munck',
      odometer: 1000,
    });
    links.set(v.assetId, await call('tracking', 'link', { assetId: v.assetId }));
  }
  return {
    links,
    sendFrame: async (tick, now = Date.now()) => {
      for (const p of demoFrame(tick, now)) await sendDemoPosition(links.get(p.assetId).identifier, p);
    },
  };
}
