import React, { useEffect, useRef, useState, useMemo } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { FileSource, PMTiles, Protocol } from 'pmtiles';
import { canAnimateFix, interpolatePosition, normalizeBearing } from './ui-semantics.mjs';
const protocol = new Protocol();
maplibregl.addProtocol('pmtiles', protocol.tile);
const colors = {
  moving: '#168447',
  stopped: '#B97710',
  offline: '#64748B',
  missing: '#64748B',
  unavailable: '#64748B',
  playback: '#2563EB',
};
const labels = {
  moving: 'Em movimento',
  stopped: 'Parado',
  offline: 'Sem sinal recente',
  missing: 'Dispositivo ausente',
  unavailable: 'Servidor indisponível',
};
const empty = { type: 'FeatureCollection', features: [] };
const collection = (features) => ({ type: 'FeatureCollection', features });
const feature = (type, coordinates, properties = {}) => ({
  type: 'Feature',
  geometry: { type, coordinates },
  properties,
});
const coords = (p) => [p.longitude, p.latitude];
function truckImage(color, heading = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const c = canvas.getContext('2d');
  c.scale(2, 2);
  c.fillStyle = color;
  c.strokeStyle = '#fff';
  c.lineWidth = 1.8;
  c.beginPath();
  c.arc(16, 16, 14, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.fillStyle = '#fff';
  c.strokeStyle = '#fff';
  c.lineWidth = 1.5;
  c.lineJoin = 'round';
  if (heading) {
    c.fillRect(11, 13, 10, 12);
    c.beginPath();
    c.moveTo(11, 12);
    c.lineTo(13, 6);
    c.lineTo(19, 6);
    c.lineTo(21, 12);
    c.closePath();
    c.fill();
    c.fillStyle = color;
    c.fillRect(14, 8, 4, 2);
    c.fillStyle = '#fff';
    for (const x of [9, 21]) for (const y of [11, 21]) c.fillRect(x, y, 2, 4);
  } else {
    c.strokeRect(6, 9, 11, 11);
    c.beginPath();
    c.moveTo(17, 13);
    c.lineTo(22, 13);
    c.lineTo(26, 17);
    c.lineTo(26, 20);
    c.lineTo(17, 20);
    c.stroke();
    for (const x of [10, 22]) {
      c.beginPath();
      c.arc(x, 22, 2.6, 0, Math.PI * 2);
      c.fill();
    }
  }
  return c.getImageData(0, 0, 64, 64);
}
function clusterImage(n) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const c = canvas.getContext('2d');
  c.scale(2, 2);
  c.beginPath();
  c.arc(16, 16, 14, 0, Math.PI * 2);
  c.fillStyle = '#1e5c83';
  c.fill();
  c.strokeStyle = 'white';
  c.lineWidth = 2;
  c.stroke();
  c.font = 'bold 11px sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = 'white';
  c.fillText(n, 16, 16);
  return c.getImageData(0, 0, 64, 64);
}
const point = (p, xy = coords(p.position)) => {
  const bearing = p.state === 'moving' ? normalizeBearing(p.position.course) : null;
  return feature('Point', xy, {
    assetId: p.assetId,
    icon: (colors[p.state] ? p.state : 'offline') + (bearing == null ? '' : '-heading'),
    rotation: bearing ?? 0,
    selected: false,
    pulse: false,
  });
};
function popupContent(p) {
  const el = document.createElement('div');
  el.className = 'tracking-popup';
  for (const [tag, value] of [
    ['strong', p.assetId + ' · ' + p.plate],
    ['span', labels[p.state] ?? p.state],
    ['span', 'Velocidade: ' + p.position.speedKmh + ' km/h'],
    ['span', 'Bateria: ' + (p.position.battery == null ? '—' : p.position.battery + '%')],
    ['span', 'Último GPS: ' + new Date(p.position.fixTime).toLocaleString('pt-BR')],
  ]) {
    const n = document.createElement(tag);
    n.textContent = value;
    el.append(n);
  }
  return el;
}
export function MapView({ rows, points, playback, areas, mapFile, asset, onSelect }) {
  const el = useRef(null),
    wrap = useRef(null),
    map = useRef(null),
    ready = useRef(false),
    fitted = useRef(false),
    previous = useRef(new Map()),
    displayed = useRef(new Map()),
    frame = useRef(0),
    popup = useRef(null),
    [mapError, setMapError] = useState(''),
    [full, setFull] = useState(false);
  const live = rows.filter((r) => r.payload.active && r.payload.position).map((r) => r.payload);
  const geometry = useMemo(() => {
    const result = [];
    if (points.length > 1) result.push(feature('LineString', points.map(coords)));
    if (points[playback]) result.push(feature('Point', coords(points[playback])));
    for (const a of areas) {
      const ring = [],
        scale = Math.max(0.05, Math.cos((a.latitude * Math.PI) / 180));
      for (let i = 0; i <= 64; i++) {
        const angle = (i / 64) * Math.PI * 2;
        ring.push([
          a.longitude + (Math.cos(angle) * a.radius) / (111320 * scale),
          a.latitude + (Math.sin(angle) * a.radius) / 111320,
        ]);
      }
      result.push(feature('Polygon', [ring]));
    }
    return collection(result);
  }, [points, playback, areas]);
  const latest = useRef(null);
  latest.current = { live, geometry, asset, onSelect };
  const layers = useMemo(() => {
    const base = {
      version: 8,
      sources: {},
      layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eaf0f3' } }],
    };
    if (mapFile) {
      const source = new FileSource(mapFile);
      protocol.add(new PMTiles(source));
      base.sources.basemap = {
        type: 'vector',
        url: 'pmtiles://' + source.getKey(),
        attribution: '© OpenStreetMap contributors · Protomaps',
      };
      base.layers.push(
        { id: 'earth', type: 'fill', source: 'basemap', 'source-layer': 'earth', paint: { 'fill-color': '#eee9de' } },
        { id: 'water', type: 'fill', source: 'basemap', 'source-layer': 'water', paint: { 'fill-color': '#add4e4' } },
        {
          id: 'buildings',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'buildings',
          minzoom: 13,
          paint: { 'fill-color': '#cfcbc3' },
        },
        {
          id: 'roads',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 15, 3] },
        },
      );
    }
    base.sources.telemetry = { type: 'geojson', data: empty };
    base.sources.fleet = { type: 'geojson', data: empty, cluster: true, clusterMaxZoom: 11, clusterRadius: 45 };
    base.layers.push(
      {
        id: 'zones',
        type: 'fill',
        source: 'telemetry',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': '#0d9488', 'fill-opacity': 0.12 },
      },
      {
        id: 'zone-edge',
        type: 'line',
        source: 'telemetry',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'line-color': '#0d9488', 'line-width': 2 },
      },
      {
        id: 'route',
        type: 'line',
        source: 'telemetry',
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: { 'line-color': '#2563eb', 'line-width': 4 },
      },
      {
        id: 'playback',
        type: 'circle',
        source: 'telemetry',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 8,
          'circle-color': '#2563eb',
          'circle-stroke-color': 'white',
          'circle-stroke-width': 2,
        },
      },
      {
        id: 'clusters',
        type: 'circle',
        source: 'fleet',
        filter: ['has', 'point_count'],
        paint: {
          'circle-radius': 18,
          'circle-color': '#1e5c83',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#fff',
        },
      },
      {
        id: 'selection',
        type: 'circle',
        source: 'fleet',
        filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'selected'], true]],
        paint: {
          'circle-radius': 20,
          'circle-color': '#2563eb',
          'circle-opacity': 0.25,
          'circle-stroke-color': '#2563eb',
          'circle-stroke-width': 2,
        },
      },
    );
    return base;
  }, [mapFile]);
  const fit = () => {
    const m = map.current;
    if (!m || !ready.current) return;
    const { live, geometry } = latest.current;
    const xy = [
      ...live.map((p) => coords(p.position)),
      ...geometry.features.flatMap((f) => (f.geometry.type === 'LineString' ? f.geometry.coordinates : [])),
    ];
    if (xy.length) {
      const bounds = new maplibregl.LngLatBounds();
      xy.forEach((c) => bounds.extend(c));
      m.fitBounds(bounds, { padding: 55, maxZoom: 15, duration: 0 });
      fitted.current = true;
    }
  };
  const paint = (data, positions, pulsing = new Set()) => {
    const m = map.current;
    if (!m || !ready.current) return;
    const features = data.live.map((p) => {
      const f = point(p, positions.get(p.assetId) ?? coords(p.position));
      f.properties.selected = p.assetId === data.asset;
      f.properties.pulse = pulsing.has(p.assetId);
      return f;
    });
    m.getSource('fleet')?.setData(collection(features));
  };
  const updateFleet = () => {
    if (!ready.current) return;
    cancelAnimationFrame(frame.current);
    const data = latest.current,
      prior = previous.current,
      starts = displayed.current,
      targets = new Map(data.live.map((p) => [p.assetId, coords(p.position)])),
      animated = new Set();
    if (data.live.length <= 100 && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      for (const p of data.live)
        if (canAnimateFix(prior.get(p.assetId), p) && starts.has(p.assetId)) animated.add(p.assetId);
    previous.current = new Map(data.live.map((p) => [p.assetId, p]));
    if (!animated.size) {
      displayed.current = targets;
      paint(data, targets);
    } else {
      let start;
      const tick = (t) => {
        start ??= t;
        const k = Math.min(1, (t - start) / 220),
          positions = new Map(targets);
        for (const id of animated) positions.set(id, interpolatePosition(starts.get(id), targets.get(id), k));
        displayed.current = positions;
        paint(latest.current, positions, k < 1 ? animated : new Set());
        if (k < 1) frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
    }
    if (popup.current) {
      const p = data.live.find((p) => p.assetId === data.asset);
      if (p) popup.current.setLngLat(coords(p.position)).setDOMContent(popupContent(p));
      else {
        popup.current.remove();
        popup.current = null;
      }
    }
    if (!fitted.current) fit();
  };
  useEffect(() => {
    setMapError('');
    ready.current = false;
    fitted.current = false;
    previous.current = new Map();
    displayed.current = new Map();
    let m, observer;
    try {
      m = new maplibregl.Map({
        container: el.current,
        style: layers,
        center: [-47.81, -21.17],
        zoom: 8,
        attributionControl: true,
      });
      map.current = m;
      m.addControl(new maplibregl.NavigationControl(), 'top-right');
      observer = new ResizeObserver(() => m.resize());
      observer.observe(el.current);
      m.on('load', () => {
        for (const [state, color] of Object.entries(colors)) {
          m.addImage(state, truckImage(color), { pixelRatio: 2 });
          m.addImage(state + '-heading', truckImage(color, true), { pixelRatio: 2 });
        }
        m.addLayer({
          id: 'fix-pulse',
          type: 'circle',
          source: 'fleet',
          filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'pulse'], true]],
          paint: {
            'circle-radius': 19,
            'circle-color': '#168447',
            'circle-opacity': 0.18,
            'circle-stroke-color': '#168447',
            'circle-stroke-opacity': 0.3,
            'circle-stroke-width': 1,
          },
        });
        m.addLayer({
          id: 'vehicles',
          type: 'symbol',
          source: 'fleet',
          filter: ['!', ['has', 'point_count']],
          layout: {
            'icon-image': ['get', 'icon'],
            'icon-rotate': ['get', 'rotation'],
            'icon-rotation-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
        });
        // Local count sprites avoid any external glyph or map service.
        for (let n = 2; n < 100; n++) m.addImage('cluster-' + n, clusterImage(String(n)), { pixelRatio: 2 });
        m.addImage('cluster-100', clusterImage('99+'), { pixelRatio: 2 });
        m.addLayer({
          id: 'cluster-icon',
          type: 'symbol',
          source: 'fleet',
          filter: ['has', 'point_count'],
          layout: {
            'icon-image': ['concat', 'cluster-', ['to-string', ['min', 100, ['get', 'point_count']]]],
            'icon-allow-overlap': true,
          },
        });
        m.on('click', 'vehicles', (e) => {
          const id = e.features?.[0]?.properties?.assetId,
            p = latest.current.live.find((v) => v.assetId === id);
          if (!p) return;
          latest.current.onSelect(id);
          popup.current?.remove();
          const nextPopup = new maplibregl.Popup({ offset: 19, closeOnClick: false })
            .setLngLat(coords(p.position))
            .setDOMContent(popupContent(p))
            .addTo(m);
          popup.current = nextPopup;
          nextPopup.on('close', () => {
            if (popup.current === nextPopup) popup.current = null;
          });
        });
        const expand = async (e) => {
          const f = e.features?.[0];
          if (!f) return;
          try {
            const zoom = await m.getSource('fleet').getClusterExpansionZoom(f.properties.cluster_id);
            m.easeTo({
              center: f.geometry.coordinates,
              zoom,
              duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200,
            });
          } catch {}
        };
        m.on('click', 'clusters', expand);
        for (const layer of ['vehicles', 'clusters']) {
          m.on('mouseenter', layer, () => {
            m.getCanvas().style.cursor = 'pointer';
          });
          m.on('mouseleave', layer, () => {
            m.getCanvas().style.cursor = '';
          });
        }
        ready.current = true;
        m.getSource('telemetry').setData(latest.current.geometry);
        updateFleet();
      });
      m.on('error', (e) => {
        if (e.error) setMapError('Mapa base indisponível. As posições continuam na tabela.');
      });
    } catch {
      setMapError('WebGL não disponível. Consulte as coordenadas na tabela.');
    }
    return () => {
      cancelAnimationFrame(frame.current);
      observer?.disconnect();
      popup.current?.remove();
      popup.current = null;
      ready.current = false;
      map.current = null;
      m?.remove();
    };
  }, [layers]);
  useEffect(() => {
    updateFleet();
  }, [rows]);
  useEffect(() => {
    if (!ready.current) return;
    map.current.getSource('telemetry')?.setData(geometry);
  }, [geometry]);
  useEffect(() => {
    fitted.current = false;
    fit();
  }, [points]);
  useEffect(() => {
    if (!ready.current) return;
    paint(latest.current, displayed.current);
    const p = latest.current.live.find((v) => v.assetId === asset);
    if (!p) {
      popup.current?.remove();
      popup.current = null;
    } else if (popup.current) popup.current.setLngLat(coords(p.position)).setDOMContent(popupContent(p));
  }, [asset]);
  useEffect(() => {
    if (!full) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFull(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [full]);
  return (
    <div ref={wrap} className={'tracking-map-wrap ' + (full ? 'map-expanded' : '')}>
      <div className="map-toolbar">
        <div className="map-legend">
          <span data-tone="good">Em movimento</span>
          <span data-tone="warn">Parado</span>
          <span data-tone="neutral">Sem sinal</span>
          <span data-tone="info">Grupo de veículos</span>
        </div>
        <div className="tracking-actions">
          <button type="button" className="secondary" onClick={fit}>
            Centralizar posições
          </button>
          <button type="button" className="secondary" aria-pressed={full} onClick={() => setFull((v) => !v)}>
            {full ? 'Sair da tela cheia' : 'Mapa em tela cheia'}
          </button>
        </div>
      </div>
      <div ref={el} className="tracking-map" aria-label="Mapa de rastreamento" />
      {mapError && <p role="status">{mapError}</p>}
      <p className="map-caption">
        Última posição recebida · agrupamentos se expandem ao clicar · movimento apenas entre pontos GPS recebidos.
      </p>
    </div>
  );
}
