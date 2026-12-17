import { Hardware, FleetWatch, matchWatch } from './hardware.jsx';
import React, { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { MapView } from './tracking-map.jsx';
import { createStreetLookup } from './reverse-geocode.mjs';
import { stateTone } from './ui-semantics.mjs';
import './tracking.css';
import { TRACKING_POLL_MS } from '../src/dashboard.js';
import { fmtTime, spot, states } from './tracking-format.js';
import { TrackingFences } from './tracking-fences.jsx';
import { TrackingHistory } from './tracking-history.jsx';
import { PairingCard } from './tracking-pairing.jsx';
import { TrackingSetup } from './tracking-setup.jsx';
import { TrackingTable } from './tracking-table.jsx';
// O mapa offline escolhido continua valendo ao sair e voltar para o Rastreamento.
let rememberedMap = null;
const noPoints = [],
  noAreas = [];
const download = (r) => {
  const url = URL.createObjectURL(new Blob(['\uFEFF', r.content], { type: 'text/csv;charset=utf-8' })),
    a = document.createElement('a');
  a.href = url;
  a.download = r.filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
function toLocal(d) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function TrackingWorkspace({ backend, auth, initial }) {
  const [data, setData] = useState(initial ?? null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [admin, setAdmin] = useState(false),
    [pair, setPair] = useState(null),
    [asset, setAsset] = useState(''),
    [mapFile, setMapFileState] = useState(() => rememberedMap),
    [history, setHistory] = useState(null),
    [from, setFrom] = useState(() => toLocal(new Date(Date.now() - 86400000))),
    [to, setTo] = useState(() => toLocal(new Date())),
    [playback, setPlayback] = useState(0),
    [playing, setPlaying] = useState(false),
    [orderId, setOrderId] = useState(''),
    [orderFence, setOrderFence] = useState(''),
    [orders, setOrders] = useState([]);
  const mounted = useRef(true),
    inflight = useRef(false);
  const control = globalThis.artisys?.tracking;
  const refresh = async () => {
    const d = await backend.load({ screenId: 'tracking', auth });
    if (mounted.current) setData(d);
    return d;
  };
  useEffect(() => {
    mounted.current = true;
    let alive = true,
      timer;
    backend
      .validate(auth)
      .then((s) => {
        if (alive) setAdmin(!!s?.user?.roles?.includes('admin'));
      })
      .catch(() => {});
    backend
      .load({ screenId: 'service-orders', auth })
      .then((r) => {
        if (alive) setOrders(r.rows.map((x) => x.payload));
      })
      .catch(() => {});
    const poll = async () => {
      if (!alive) return;
      if (!inflight.current) {
        inflight.current = true;
        try {
          await refresh();
        } catch (e) {
          if (alive) setError(e.message);
        } finally {
          inflight.current = false;
        }
      }
      if (alive) timer = setTimeout(poll, TRACKING_POLL_MS);
    };
    poll();
    return () => {
      alive = false;
      mounted.current = false;
      clearTimeout(timer);
    };
  }, [backend, auth]);
  useEffect(() => {
    if (!playing || !history?.points?.length) return;
    const id = setInterval(
      () =>
        setPlayback((v) => {
          if (v >= history.points.length - 1) {
            setPlaying(false);
            return v;
          }
          return v + 1;
        }),
      400,
    );
    return () => clearInterval(id);
  }, [playing, history]);
  const run = async (fn, { reload = true } = {}) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await fn();
      if (reload) await refresh();
      return result;
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const call = (action, input) => backend.action({ screenId: 'tracking', action, input, auth });
  const range = () => ({ assetId: asset, from: new Date(from).toISOString(), to: new Date(to).toISOString() });
  const showHistory = (r) => {
    if (!r) return;
    setHistory(r);
    setPlayback(0);
    setPlaying(false);
  };
  const setMapFile = (f) => {
    rememberedMap = f;
    setMapFileState(f);
  };
  const rows = data?.rows ?? [],
    status = data?.status ?? {},
    vehicles = data?.vehicles ?? [],
    linked = rows.find((r) => r.payload.assetId === asset)?.payload;
  const [filter, setFilter] = useState('');
  const [tv, setTv] = useState(false);
  const visible = useMemo(() => (filter ? rows.filter((r) => matchWatch(r, filter)) : rows), [rows, filter]);
  const lookup = useMemo(() => (mapFile ? createStreetLookup(mapFile) : null), [mapFile]);
  const [streets, setStreets] = useState({});
  // Nomes de rua são procurados no mapa só para o que está à vista, não para a frota inteira.
  const [pageRows, setPageRows] = useState([]);
  useEffect(() => {
    if (!lookup) return;
    let on = true;
    const wanted = [...pageRows.map((r) => r.payload.position).filter(Boolean), ...(history?.stops ?? [])].filter(
      (p) =>
        Number.isFinite(p.latitude) &&
        Number.isFinite(p.longitude) &&
        streets[spot(p.latitude, p.longitude)] === undefined,
    );
    if (!wanted.length) return;
    Promise.all(wanted.map(async (p) => [spot(p.latitude, p.longitude), await lookup(p.latitude, p.longitude)])).then(
      (list) => {
        if (on) setStreets((s) => ({ ...s, ...Object.fromEntries(list) }));
      },
    );
    return () => {
      on = false;
    };
  }, [lookup, pageRows, history]);
  const archived = vehicles.find((v) => v.assetId === asset)?.archived;
  const paired = rows.filter((r) => r.payload.active);
  const stats = ['moving', 'stopped', 'offline'].map((s) => [
    states[s],
    status.online && !data?.error
      ? rows.filter((r) => r.payload.state === s || (s === 'offline' && r.payload.state === 'missing')).length
      : '—',
    stateTone(s),
  ]);
  useEffect(() => {
    if (!pair) return;
    const hide = () => setPair(null);
    const timer = setTimeout(hide, 120000);
    const onVisibility = () => {
      if (document.hidden) hide();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [pair]);
  const chooseAsset = useCallback((v) => {
    setAsset(v);
    setPair(null);
    setHistory(null);
    setPlayback(0);
    setPlaying(false);
    setOrderId('');
    setOrderFence('');
  }, []);
  if (tv)
    return (
      <section className="tracking-tv" role="region" aria-label="Painel TV">
        <div className="section-header">
          <h2>Monitoramento da frota · {status.online ? 'Servidor conectado' : 'Servidor indisponível'}</h2>
          <button onClick={() => setTv(false)}>Sair do modo TV</button>
        </div>
        <div className="tracking-kpis">
          {stats.map(([label, n, tone]) => (
            <div className="semantic-card" data-tone={tone} key={label}>
              <span>{label}</span>
              <strong>{n}</strong>
            </div>
          ))}
        </div>
        <MapView
          rows={rows}
          points={noPoints}
          playback={0}
          areas={data?.geofences ?? noAreas}
          mapFile={mapFile}
          asset={asset}
          onSelect={chooseAsset}
        />
        <h3>Alertas ativos</h3>
        <div className="tracking-tv-alerts">
          {rows
            .filter((r) => r.payload.alert)
            .map(({ payload: p }) => (
              <p key={p.assetId}>
                {p.plate} · {p.alert}
              </p>
            ))}
        </div>
      </section>
    );
  return (
    <section className="content-panel tracking-workspace">
      <div className="section-header">
        <div>
          <h2>Localização da frota</h2>
          <p>Atualização a cada 5 segundos. O GPS não altera o hodômetro registrado.</p>
        </div>
        <span className={'tracking-status ' + (status.online ? 'online' : '')}>
          {status.online
            ? 'Servidor conectado'
            : status.configured
              ? 'Servidor indisponível'
              : 'Rastreamento não configurado'}
        </span>
      </div>
      <button type="button" className="secondary" onClick={() => setTv(true)}>
        Modo painel TV
      </button>
      {error && (
        <div className="notice notice-error" role="alert">
          {error}
        </div>
      )}
      {data?.error && <p role="status">{data.error}</p>}
      {notice && (
        <div className="notice notice-success" role="status">
          {notice}
        </div>
      )}
      {admin && control && <TrackingSetup {...{ status, control, auth, busy, run, setNotice }} />}
      {!status.configured && (!control || !admin) && (
        <p>Configure o serviço pelo computador principal com um administrador.</p>
      )}
      <div className="tracking-kpis">
        {stats.map(([label, n, tone]) => (
          <div key={label} className="semantic-card" data-tone={tone}>
            <span>{label}</span>
            <strong>{n}</strong>
          </div>
        ))}
        <div className="semantic-card" data-tone="info">
          <span>Dispositivos vinculados</span>
          <strong>{paired.length}</strong>
        </div>
      </div>
      <FleetWatch
        acknowledge={admin ? (x) => run(() => call('acknowledge', { id: x.id, assetId: x.assetId })) : null}
        history={data?.alertHistory}
        searchAlerts={(input) => call('searchAlerts', input)}
        rows={rows}
        filter={filter}
        setFilter={(v) => {
          setFilter(v);
          chooseAsset('');
        }}
        select={(v) => {
          setFilter('');
          chooseAsset(v);
        }}
      />
      <label>
        Veículo
        <select value={asset} onChange={(e) => chooseAsset(e.target.value)}>
          <option value="">Selecione um caminhão</option>
          {vehicles.map((v) => (
            <option key={v.assetId} value={v.assetId}>
              {v.plate} · {v.assetId}
            </option>
          ))}
        </select>
      </label>
      {admin && status.online && asset && (
        <div className="tracking-actions">
          {linked?.active ? (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    'Revogar este identificador? O dispositivo perderá o vínculo. Confira se a partida está liberada antes de remover o equipamento.',
                  )
                )
                  run(async () => {
                    await call('revoke', { assetId: asset });
                    setPair(null);
                    setNotice('Dispositivo revogado.');
                  });
              }}
            >
              Revogar dispositivo
            </button>
          ) : (
            !archived && (
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const p = await call('link', { assetId: asset });
                    setPair(p);
                  })
                }
              >
                Vincular celular
              </button>
            )
          )}
        </div>
      )}
      {admin && asset && !archived && (linked?.active || status.online) && (
        <Hardware
          key={asset + ':' + linked?.deviceId + ':' + linked?.active}
          asset={asset}
          linked={linked}
          control={control}
          call={call}
          run={run}
          busy={busy}
          setNotice={setNotice}
        />
      )}
      {pair && <PairingCard pair={pair} onHide={() => setPair(null)} />}
      <details className="tracking-settings map-settings">
        <summary>Mapa offline (.pmtiles){mapFile ? ' · configurado' : ''}</summary>
        <label>
          Selecionar mapa local
          <input type="file" accept=".pmtiles" onChange={(e) => setMapFile(e.target.files?.[0] ?? null)} />
        </label>
        {mapFile && (
          <button type="button" className="secondary" onClick={() => setMapFile(null)}>
            Remover mapa
          </button>
        )}
        {!mapFile && (
          <p>
            Sem arquivo de mapa, são exibidas coordenadas e trajetos sobre fundo neutro, sem enviar a localização a
            terceiros.
          </p>
        )}
      </details>
      <MapView
        rows={visible}
        points={history?.points ?? noPoints}
        playback={playback}
        areas={data?.geofences ?? noAreas}
        mapFile={mapFile}
        asset={asset}
        onSelect={chooseAsset}
      />
      <TrackingTable rows={visible} filter={filter} onSelect={chooseAsset} streets={streets} onPage={setPageRows} />
      <h3>Alertas recentes de cercas (15 min)</h3>
      {data?.recentEvents?.length ? (
        data.recentEvents.map((e) => (
          <p className="geofence-event" data-tone={e.type === 'geofenceEnter' ? 'good' : 'info'} key={e.id}>
            <strong>{e.type === 'geofenceEnter' ? 'Entrada' : 'Saída'}</strong> · {e.assetId} ·{' '}
            {data.geofences?.find((f) => f.geofenceId === e.geofenceId)?.name ?? e.geofenceId} · {fmtTime(e.eventTime)}
          </p>
        ))
      ) : (
        <p>Nenhum alerta recente.</p>
      )}
      <h3>Histórico e deslocamentos</h3>
      <div className="tracking-fields">
        <label>
          De
          <input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          Até
          <input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button
          className="primary"
          disabled={busy || !linked || !status.online || !from || !to}
          onClick={() => run(async () => showHistory(await call('history', range())), { reload: false })}
        >
          Consultar trajeto
        </button>
        <button
          className="secondary"
          disabled={busy || !linked || !status.online}
          onClick={() => run(async () => download(await call('export', range())), { reload: false })}
        >
          Exportar CSV
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy || !linked || !status.online}
          onClick={() => run(async () => download(await call('telemetryReport', range())), { reload: false })}
        >
          Exportar indicadores de telemetria
        </button>
      </div>
      {history && (
        <TrackingHistory
          {...{ history, streets, playback, setPlayback, playing, setPlaying }}
          geofences={data?.geofences ?? noAreas}
        />
      )}
      <TrackingFences
        {...{ admin, linked, asset, busy, run, call, setNotice }}
        geofences={data?.geofences ?? noAreas}
        online={status.online}
      />
      <h3>Ordens de serviço</h3>
      <div className="tracking-fields">
        <label>
          OS do caminhão
          <select value={orderId} onChange={(e) => setOrderId(e.target.value)}>
            <option value="">Selecione</option>
            {orders
              .filter((o) => o.assetId === asset)
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.description} · {o.status}
                </option>
              ))}
          </select>
        </label>
        {admin && (
          <label>
            Cerca de atendimento (opcional)
            <select value={orderFence} onChange={(e) => setOrderFence(e.target.value)}>
              <option value="">Sem cerca vinculada</option>
              {(data?.geofences ?? [])
                .filter((f) => f.assetId === asset)
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {admin && (
          <button
            className="secondary"
            disabled={busy || !orderId || !linked}
            onClick={() =>
              run(async () => {
                await call('associate', { assetId: asset, orderId, geofenceId: orderFence });
                setNotice('OS vinculada.');
              })
            }
          >
            Vincular à OS
          </button>
        )}
        <button
          className="primary"
          disabled={busy || !orderId || !data?.associations?.some((x) => x.orderId === orderId) || !status.online}
          onClick={() => run(async () => showHistory(await call('orderHistory', { orderId })), { reload: false })}
        >
          Trajeto durante a OS
        </button>
      </div>
      <p className="tracking-note">
        Rastreamento profissional com ciência dos motoristas. O histórico depende de GPS, bateria, dados e
        disponibilidade do computador; o celular não comprova sozinho a presença do caminhão.
      </p>
    </section>
  );
}
