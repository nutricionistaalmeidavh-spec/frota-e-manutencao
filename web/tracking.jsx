import { Hardware, FleetWatch, matchWatch } from './hardware.jsx';
import React, { useEffect, useRef, useState, useMemo } from 'react';
import { MapView } from './tracking-map.jsx';
import { createStreetLookup } from './reverse-geocode.mjs';
import { stateTone } from './ui-semantics.mjs';
import './tracking.css';
import { TRACKING_POLL_MS } from '../src/dashboard.js';
import { QRCodeSVG } from 'qrcode.react';
import { trackingPairingUrl } from '../src/tracking-pairing.js';
// O mapa offline escolhido continua valendo ao sair e voltar para o Rastreamento.
let rememberedMap = null;
const shortAddress = (a) =>
  a
    ? String(a)
        .split(',')
        .map((x) => x.trim())
        .filter((x) => x && !/^(BR|Brasil|Brazil)$/i.test(x))
        .slice(0, 3)
        .join(', ')
    : null;
const fmtTime = (x) => (x ? new Date(x).toLocaleString('pt-BR') : '—');
const fmtDuration = (ms) => {
  const m = Math.round((ms ?? 0) / 60000);
  return Math.floor(m / 60) + 'h ' + (m % 60) + 'min';
};
const states = {
  moving: 'Em movimento',
  stopped: 'Estacionado',
  offline: 'Sem sinal recente',
  unavailable: 'Servidor indisponível',
  missing: 'Dispositivo ausente',
  revoked: 'Revogado',
};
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
    [token, setToken] = useState(''),
    [publicUrl, setPublicUrl] = useState(''),
    [mapFile, setMapFileState] = useState(() => rememberedMap),
    [history, setHistory] = useState(null),
    [from, setFrom] = useState(() => toLocal(new Date(Date.now() - 86400000))),
    [to, setTo] = useState(() => toLocal(new Date())),
    [playback, setPlayback] = useState(0),
    [playing, setPlaying] = useState(false),
    [fence, setFence] = useState({ name: '', latitude: '', longitude: '', radius: '150' }),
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
  const visible = useMemo(() => (filter ? rows.filter((r) => matchWatch(r, filter)) : rows), [rows, filter]);
  const lookup = useMemo(() => (mapFile ? createStreetLookup(mapFile) : null), [mapFile]);
  const [streets, setStreets] = useState({});
  const spot = (lat, lon) =>
    Number.isFinite(lat) && Number.isFinite(lon) ? lat.toFixed(4) + ',' + lon.toFixed(4) : '';
  useEffect(() => {
    if (!lookup) return;
    let on = true;
    const wanted = [...rows.map((r) => r.payload.position).filter(Boolean), ...(history?.stops ?? [])].filter(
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
  }, [lookup, rows, history]);
  const pairingUrl = pair ? trackingPairingUrl(pair) : null;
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
  const chooseAsset = (v) => {
    setAsset(v);
    setPair(null);
    setHistory(null);
    setPlayback(0);
    setPlaying(false);
    setOrderId('');
    setOrderFence('');
  };
  const [diagnosis, setDiagnosis] = useState(null);
  const serviceAction = (action) => run(() => control.service(auth, action));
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
      {admin && control && (
        <details className="tracking-settings" open={!status.configured ? true : undefined}>
          <summary>Configuração do rastreamento</summary>
          <p>
            Módulo opcional. Extraia a pasta tracking do pacote ArtiSys-GPS.zip em resources da instalação antes de
            instalar. Nenhum download automático.
          </p>
          <div className="tracking-actions">
            <button className="secondary" disabled={busy} onClick={() => serviceAction('install')}>
              Instalar serviços GPS
            </button>
            <button className="secondary" disabled={busy} onClick={() => serviceAction('start')}>
              Iniciar serviços
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (confirm('Interromper o recebimento de GPS?')) serviceAction('stop');
              }}
            >
              Parar serviços
            </button>
          </div>
          <p>
            Serviços Windows: {status.service?.ArtiSysTracking ?? '—'} · PostgreSQL:{' '}
            {status.service?.ArtiSysTrackingPostgres ?? '—'} · Túnel: {status.service?.ArtiSysTrackingTunnel ?? '—'}
          </p>
          <p>
            Em instalação nova, aguarde a configuração automática. Para servidor existente, use uma conta sem
            administração, com comandos restritos. Nunca exponha a porta 8082.
          </p>
          <form
            className="tracking-fields"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await control.configure(auth, { token, publicUrl });
                setToken('');
                setNotice('Configuração salva com proteção do Windows.');
              });
            }}
          >
            <label>
              Token Traccar
              <input
                required={!status.configured}
                type="password"
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
            <label>
              Endereço HTTPS do celular (opcional)
              <input
                type="url"
                placeholder="https://gps.empresa.com.br"
                value={publicUrl}
                onChange={(e) => setPublicUrl(e.target.value)}
              />
            </label>
            <button className="primary" disabled={busy || (!token && !status.configured)}>
              Salvar conexão
            </button>
          </form>
          <div className="tracking-actions">
            {[
              ['hardware', 'Ativar GT06 e Teltonika'],
              ['phones', 'Usar somente celulares'],
            ].map(([id, label]) => (
              <button
                key={id}
                className="secondary"
                disabled={busy}
                onClick={() => {
                  if (confirm(label + '? A configuração local será alterada. Nenhuma porta pública será aberta.'))
                    run(async () => {
                      await control.service(auth, id);
                      setNotice('Serviço reconfigurado. ' + label + '.');
                    });
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {control.relay && (
            <details>
              <summary>Entrada TCP pela rede privada</summary>
              <p>
                Ative GT06 e Teltonika e configure a VPN antes de liberar as portas 5023 e 5027. Aceita um IP de origem.
                Não expõe o painel.
              </p>
              <p role="status">
                {status.service?.relay?.message ||
                  (status.service?.relay?.config
                    ? 'Interface ' +
                      status.service.relay.config.address +
                      ' · origem ' +
                      status.service.relay.config.peer +
                      ' · conexões ' +
                      status.service.relay.connections
                    : 'Desativada')}
              </p>
              <form
                className="tracking-fields"
                onSubmit={(e) => {
                  e.preventDefault();
                  const input = Object.fromEntries(new FormData(e.currentTarget));
                  if (confirm('Receber GPS de ' + input.peer + ' pela interface ' + input.address + '?'))
                    run(() => control.relay(auth, input));
                }}
              >
                <label>
                  IP local da VPN
                  <input required name="address" placeholder="10.20.0.2" />
                </label>
                <label>
                  IP do encaminhador
                  <input required name="peer" placeholder="10.20.0.1" />
                </label>
                <button disabled={busy}>Ativar entrada TCP</button>
                <button type="button" disabled={busy} onClick={() => run(() => control.relay(auth, null))}>
                  Desativar entrada
                </button>
              </form>
            </details>
          )}
          <div className="tracking-actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => run(async () => setDiagnosis(await control.service(auth, 'diagnose')))}
            >
              Diagnosticar GPS
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (confirm('Gerar e salvar novo token da conta de operação local?'))
                  run(async () => {
                    await control.service(auth, 'renew');
                    setNotice('Token renovado para a instalação local.');
                  });
              }}
            >
              Renovar token local
            </button>
          </div>
          {diagnosis && (
            <section role="status">
              <h4>Diagnóstico local</h4>
              <p>{diagnosis.online ? 'API autenticada' : 'Confira os serviços e o token da conta de operação.'}</p>
              {diagnosis.protocols.map((p) => (
                <p key={p.port}>
                  {p.protocol.toUpperCase()} · TCP {p.port} ·{' '}
                  {p.listening ? 'porta local ativa' : 'ative os protocolos físicos'} · {p.received} dispositivos com
                  posição válida
                </p>
              ))}
              <p>
                {diagnosis.relay.config
                  ? 'Conexões na rede privada: ' + diagnosis.relay.connections
                  : 'Entrada privada desativada.'}{' '}
                A porta local ativa não comprova comunicação pela rede da operadora.
              </p>
            </section>
          )}
          <p>
            URL atual: {status.publicUrl || 'não definida'}. Cloudflare opcional: crie um túnel exclusivo com origem
            HTTP 127.0.0.1:5055, sem cache ou desafio interativo; use rate limit por IP. Nunca publique o painel.
          </p>
          <div className="tracking-actions">
            <button className="secondary" disabled={busy} onClick={() => serviceAction('tunnel')}>
              Configurar túnel opcional
            </button>
            <button className="secondary" disabled={busy} onClick={() => serviceAction('tunnel-stop')}>
              Desativar túnel
            </button>
            <button className="secondary" disabled={busy} onClick={() => serviceAction('backup')}>
              Backup GPS
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (confirm('Restaurar telemetria exige confirmação adicional.')) serviceAction('restore');
              }}
            >
              Restaurar GPS
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    'O administrador escolherá o período a manter e confirmará a limpeza no Windows. Será criado backup antes da exclusão. Continuar?',
                  )
                )
                  serviceAction('retention');
              }}
            >
              Aplicar retenção GPS
            </button>
          </div>
        </details>
      )}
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
      {pair && (
        <div className="tracking-pair">
          <h3>Configurar Traccar Client</h3>
          <p>O identificador e o QR ficam visíveis por até dois minutos. Ocultá-los não revoga o dispositivo.</p>
          <p>
            Instale o aplicativo oficial para Android ou iOS. Informe os dados abaixo e autorize localização em segundo
            plano durante o expediente. O identificador é um segredo; compartilhe apenas com o motorista responsável.
          </p>
          <label>
            Identificador
            <input readOnly value={pair.identifier} onFocus={(e) => e.target.select()} />
          </label>
          <label>
            URL do servidor
            <input readOnly value={pair.serverUrl || 'Configure primeiro o endereço HTTPS no desktop.'} />
          </label>
          {pairingUrl && (
            <div>
              <QRCodeSVG
                value={pairingUrl}
                size={220}
                marginSize={4}
                level="M"
                role="img"
                aria-label="QR de configuração do Traccar Client"
              />
              <p>
                Abra o leitor QR dentro do Traccar Client e confira a configuração antes de ativar. Não compartilhe o QR
                publicamente.
              </p>
            </div>
          )}
          <p>
            Ative armazenamento offline e use intervalo inicial de 30–60 segundos. Confira a primeira posição na tabela.
            Este identificador não será mostrado novamente; para substituí-lo, revogue e vincule.
          </p>
          <button className="secondary" onClick={() => setPair(null)}>
            Ocultar credenciais
          </button>
        </div>
      )}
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
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Veículo</th>
              <th>Estado</th>
              <th>Velocidade</th>
              <th>Ignição</th>
              <th>Bateria</th>
              <th>Alimentação</th>
              <th>Último GPS</th>
              <th>Localização</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const p = r.payload,
                pos = p.position;
              return (
                <tr key={r.id} onClick={() => chooseAsset(p.assetId)}>
                  <td>
                    <button className="secondary" onClick={() => chooseAsset(p.assetId)}>
                      {p.plate}
                    </button>
                    {p.guardedAt && p.active && <small> · Vigilância</small>}
                  </td>
                  <td>
                    <span className="status-pill semantic-pill" data-tone={stateTone(p.state)}>
                      {states[p.state] ?? p.state}
                    </span>
                  </td>
                  <td>{pos ? pos.speedKmh + ' km/h' : '—'}</td>
                  <td>{!p.live || pos?.ignition == null ? '—' : pos.ignition ? 'Ligada' : 'Desligada'}</td>
                  <td>
                    {pos?.battery != null
                      ? pos.battery + '%'
                      : pos?.batteryVolts != null
                        ? pos.batteryVolts + ' V'
                        : '—'}
                  </td>
                  <td>{pos?.voltage != null ? pos.voltage + ' V' : '—'}</td>
                  <td>
                    {fmtTime(pos?.fixTime)}
                    {pos?.delayed ? ' · recebido com atraso' : ''}
                  </td>
                  <td>
                    {pos
                      ? (() => {
                          const street =
                            shortAddress(pos.address) ?? streets[spot(pos.latitude, pos.longitude)] ?? null;
                          return (
                            <span
                              className="place-cell"
                              title={pos.latitude.toFixed(5) + ', ' + pos.longitude.toFixed(5)}
                            >
                              <b>{street ?? p.place ?? 'Local sem nome'}</b>
                              <small>
                                {[street ? p.place : null, pos.latitude.toFixed(5) + ', ' + pos.longitude.toFixed(5)]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </small>
                            </span>
                          );
                        })()
                      : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!visible.length && <p>{filter ? 'Nenhum veículo neste filtro.' : 'Nenhum dispositivo vinculado.'}</p>}
      </div>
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
      </div>
      {history && (
        <div>
          {history.order && (
            <p>
              OS: {history.order.id} · Chegada: {fmtTime(history.order.arrival)} · Saída:{' '}
              {fmtTime(history.order.departure)} · Distância estimada: {history.order.estimatedDistanceKm.toFixed(2)} km
            </p>
          )}
          <p>
            {history.points.length} posições · {history.trips.reduce((n, x) => n + x.distanceKm, 0).toFixed(2)} km
            estimados · Em movimento: {fmtDuration(history.trips.reduce((n, x) => n + x.durationMs, 0))} · Paradas:{' '}
            {fmtDuration(history.stops.reduce((n, x) => n + x.durationMs, 0))}
          </p>
          {history.truncated && <p role="alert">Limite de posições atingido. Consulte um intervalo menor.</p>}
          {history.points.length > 0 && (
            <>
              <label>
                Reprodução · {fmtTime(history.points[playback]?.fixTime)}
                <input
                  type="range"
                  min="0"
                  max={history.points.length - 1}
                  value={playback}
                  onChange={(e) => setPlayback(Number(e.target.value))}
                />
              </label>
              <button
                className="secondary"
                onClick={() => {
                  if (playback === history.points.length - 1) setPlayback(0);
                  setPlaying((v) => !v);
                }}
              >
                {playing ? 'Pausar' : 'Reproduzir'}
              </button>
            </>
          )}
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Local</th>
                  <th>Início</th>
                  <th>Fim</th>
                  <th>Duração</th>
                  <th>Distância</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ...history.trips.map((x) => ({ ...x, kind: 'Trajeto' })),
                  ...history.stops.map((x) => ({ ...x, kind: 'Parada' })),
                ]
                  .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))
                  .map((x, i) => (
                    <tr key={i}>
                      <td>{x.kind}</td>
                      <td>
                        {x.kind === 'Parada'
                          ? (shortAddress(x.address) ?? streets[spot(x.latitude, x.longitude)] ?? '—')
                          : [shortAddress(x.startAddress), shortAddress(x.endAddress)].filter(Boolean).join(' → ') ||
                            '—'}
                      </td>
                      <td>{fmtTime(x.startTime)}</td>
                      <td>{fmtTime(x.endTime)}</td>
                      <td>{fmtDuration(x.durationMs)}</td>
                      <td>{x.distanceKm.toFixed(2)} km</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <h4>Entradas e saídas de cercas</h4>
          {history.events.length ? (
            history.events.map((e, i) => (
              <p key={i}>
                {fmtTime(e.eventTime)} · {e.type === 'geofenceEnter' ? 'Entrada' : 'Saída'} ·{' '}
                {data?.geofences?.find((f) => f.geofenceId === e.geofenceId)?.name ?? e.geofenceId}
              </p>
            ))
          ) : (
            <p>Nenhum evento no período.</p>
          )}
        </div>
      )}
      <h3>Cercas virtuais</h3>
      {data?.geofences?.map((f) => (
        <p key={f.id}>
          {f.name} · {f.assetId} · {f.radius} m
        </p>
      ))}
      {admin && linked?.active && (
        <form
          className="tracking-fields"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await call('geofence', { ...fence, assetId: asset });
              setFence({ name: '', latitude: '', longitude: '', radius: '150' });
              setNotice('Cerca criada.');
            });
          }}
        >
          {[
            ['name', 'Nome'],
            ['latitude', 'Latitude'],
            ['longitude', 'Longitude'],
            ['radius', 'Raio (m)'],
          ].map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                required
                type={key === 'name' ? 'text' : 'number'}
                step={key === 'radius' ? '1' : 'any'}
                value={fence[key]}
                onChange={(e) => setFence((f) => ({ ...f, [key]: e.target.value }))}
              />
            </label>
          ))}
          <button
            type="button"
            className="secondary"
            disabled={!linked.position}
            onClick={() =>
              setFence((f) => ({
                ...f,
                latitude: String(linked.position.latitude),
                longitude: String(linked.position.longitude),
              }))
            }
          >
            Usar posição atual
          </button>
          <button className="primary" disabled={busy || !status.online}>
            Criar cerca
          </button>
        </form>
      )}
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
