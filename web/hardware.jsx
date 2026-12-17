import React, { useState, useEffect, useRef } from 'react';
import { AlertHistory } from './alert-history.jsx';
import { ports, starterProfile } from '../src/hardware.js';

// Uma queda do servidor coloca a frota inteira em alerta; a lista completa fica no filtro.
const MAX_ALARMS = 30;
export function FleetWatch({ acknowledge, history = [], rows, filter, setFilter, select, searchAlerts }) {
  const [sound, setSound] = useState(false);
  const audio = useRef(null),
    last = useRef(null);
  useEffect(() => {
    if (!sound || !history[0] || history[0].id === last.current) return;
    last.current = history[0].id;
    if (history[0].severity !== 'critical' || history[0].ack || Date.now() - Date.parse(history[0].at) > 120000) return;
    const context = audio.current;
    if (!context || context.state !== 'running') return;
    const oscillator = context.createOscillator(),
      gain = context.createGain();
    oscillator.frequency.value = 660;
    gain.gain.value = 0.12;
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.3);
  }, [sound, history]);
  useEffect(
    () => () => {
      void audio.current?.close();
    },
    [],
  );
  async function toggleSound() {
    if (sound) {
      setSound(false);
      return;
    }
    try {
      audio.current ??= new (globalThis.AudioContext || globalThis.webkitAudioContext)();
      await audio.current.resume();
      last.current = history[0]?.id;
      setSound(true);
    } catch {
      setSound(false);
    }
  }
  const alarms = rows.filter((r) => r.payload.alert);
  const plates = new Map(rows.map((r) => [r.payload.assetId, r.payload.plate]));
  const recent = history.map((x) => ({ ...x, key: x.id, plate: plates.get(x.assetId) ?? x.assetId }));
  return (
    <div className="tracking-settings">
      <div className="section-header">
        <h3>Central de monitoramento</h3>
        <label>
          Exibir no mapa e na lista
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">Todos ({rows.length})</option>
            <option value="alarm">Com alerta ({alarms.length})</option>
            <option value="guard">Sob vigilância</option>
            <option value="physical">Rastreadores físicos</option>
            <option value="offline">Sem comunicação</option>
          </select>
        </label>
      </div>
      <button type="button" className="secondary" aria-pressed={sound} onClick={toggleSound}>
        {sound ? 'Silenciar alertas' : 'Ativar som de alertas críticos'}
      </button>
      <div aria-live="polite">
        {alarms.slice(0, MAX_ALARMS).map(({ payload: p }) => (
          <button className="watch-warning" key={p.assetId} onClick={() => select(p.assetId)}>
            <strong>{p.plate}</strong> · {p.alert} ·{' '}
            {new Date(p.lossAt ?? p.position?.fixTime).toLocaleTimeString('pt-BR')}
          </button>
        ))}
        {alarms.length > MAX_ALARMS && (
          <p>
            Mais {alarms.length - MAX_ALARMS} veículos com alerta. Escolha “Com alerta” para ver todos na lista e no
            mapa.
          </p>
        )}
      </div>
      {recent.length > 0 && (
        <details>
          <summary>Últimos alertas ({recent.length})</summary>
          {recent.map((x) => (
            <p key={x.key}>
              {new Date(x.at).toLocaleString('pt-BR')} · {x.plate} · {x.alert}{' '}
              {x.ack ? (
                <small>
                  Visto por {x.ack.by} em {new Date(x.ack.at).toLocaleString('pt-BR')}
                </small>
              ) : (
                acknowledge && (
                  <button type="button" className="secondary" onClick={() => acknowledge(x)}>
                    Reconhecer alerta
                  </button>
                )
              )}
            </p>
          ))}
        </details>
      )}
      {searchAlerts && <AlertHistory search={searchAlerts} plates={plates} acknowledge={acknowledge} />}
      <p>Horários dos alertas em hora local. Sem comunicação, a posição exibida pode estar desatualizada.</p>
    </div>
  );
}
export function matchWatch({ payload: p }, filter) {
  switch (filter) {
    case 'alarm':
      return !!p.alert;
    case 'guard':
      return p.active && !!p.guardedAt;
    case 'physical':
      return p.active && !!p.hardware;
    case 'offline':
      return p.active && !p.live && p.state !== 'stopped';
    default:
      return true;
  }
}
export function Hardware({ asset, linked: p, control, call, run, busy, setNotice }) {
  const [protocol, setProtocol] = useState('gt06');
  const [model, setModel] = useState('custom');
  const [log, setLog] = useState(null);
  const [step, setStep] = useState(1);
  if (!p?.active)
    return (
      <details className="tracking-settings">
        <summary>Configurar rastreador físico</summary>
        <h3>
          Etapa {step} de 2 · {step === 1 ? 'Conexão' : 'Identificação'}
        </h3>
        {step === 1 ? (
          <div>
            <div className="tracking-fields">
              <label>
                Protocolo do equipamento
                <select
                  value={protocol}
                  onChange={(e) => {
                    setProtocol(e.target.value);
                    setModel('custom');
                  }}
                >
                  <option value="gt06">GT06</option>
                  <option value="teltonika">Teltonika</option>
                </select>
              </label>
              <strong>TCP · porta {ports[protocol]}</strong>
              {protocol === 'teltonika' && (
                <label>
                  Modelo
                  <select value={model} onChange={(e) => setModel(e.target.value)}>
                    <option value="custom">Outro modelo (verificar manual)</option>
                    <option value="FMB920">Teltonika FMB920</option>
                  </select>
                </label>
              )}
            </div>
            <p>
              Confira o protocolo no manual. No Windows, ative as portas locais em Configuração do rastreamento. O
              celular continua disponível.
            </p>
            <p>
              Use um encaminhador TCP de rede privada até 127.0.0.1:{ports[protocol]}. Configure o aparelho para enviar
              o IMEI ao endereço acessível dessa rede. A URL HTTPS do celular não serve para TCP.
            </p>
            <button className="primary" onClick={() => setStep(2)}>
              Identificar aparelho
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const hardware = { protocol, ...Object.fromEntries(new FormData(form)) };
              run(async () => {
                await call('link', { assetId: asset, hardware });
                form.reset();
                setNotice('Rastreador cadastrado. Aguarde a primeira posição e confira o protocolo e a placa.');
              });
            }}
          >
            <p>
              {protocol.toUpperCase()} · TCP {ports[protocol]} · somente equipamentos que transmitem o IMEI completo.
            </p>
            <div className="tracking-fields">
              <label>
                Fabricante
                <input
                  name="manufacturer"
                  defaultValue={model === 'FMB920' ? 'Teltonika' : ''}
                  required
                  maxLength={60}
                />
              </label>
              <label>
                Modelo
                <input name="model" defaultValue={model === 'FMB920' ? model : ''} required maxLength={60} />
              </label>
              <label>
                IMEI
                <input name="imei" required autoComplete="off" inputMode="numeric" pattern="[0-9]{15}" maxLength={15} />
              </label>
              <button type="button" className="secondary" onClick={() => setStep(1)}>
                Voltar
              </button>
              <button className="primary" disabled={busy}>
                Vincular rastreador
              </button>
            </div>
          </form>
        )}
      </details>
    );
  const ids = { assetId: asset, deviceId: p.deviceId };
  const refreshLog = async () => setLog(await call('starterLog', ids));
  const canRequest =
    p.live && p.position?.ignition === false && p.position.motion === false && p.position.speedKmh === 0;
  return (
    <div className="tracking-settings">
      <div className="tracking-actions">
        <strong>
          {p.hardware
            ? p.hardware.manufacturer +
              ' ' +
              p.hardware.model +
              ' · ' +
              p.hardware.protocol +
              ' · IMEI …' +
              p.hardware.ending
            : 'Celular'}{' '}
          · ID {p.deviceId}
        </strong>
        {!p.guardedAt && (
          <label>
            Alerta sem sinal (min)
            <input id="guard-timeout" type="number" min="1" max="120" defaultValue="3" />
          </label>
        )}
        <button
          className="secondary"
          disabled={busy}
          onClick={() => {
            const minutes = p.guardedAt ? 3 : document.getElementById('guard-timeout').value;
            if (minutes !== null)
              run(() => call('guard', { ...ids, enabled: !p.guardedAt, timeoutMinutes: Number(minutes) }));
          }}
        >
          {p.guardedAt ? 'Desativar vigilância' : 'Vigiar veículo estacionado'}
        </button>
      </div>
      {p.hardware && (
        <p role="status">
          {!p.position
            ? 'Aguardando primeira posição. Confira APN, destino e porta TCP.'
            : p.position.protocol !== p.hardware.protocol
              ? 'Protocolo recebido divergente.'
              : 'Posição recebida em ' + new Date(p.position.fixTime).toLocaleString('pt-BR')}
        </p>
      )}
      {p.guardedAt && <p>Vigilância ativa · alertas de movimento e ignição no painel.</p>}
      {starterProfile(p) && control && (
        <details>
          <summary>Controle de partida e auditoria</summary>
          <p>
            Para o laudo, informe o veículo {asset}, dispositivo {p.deviceId} e início do vínculo {p.linkedAt}.
          </p>

          {control.commissioned !== false && !canRequest && (
            <p>É preciso receber velocidade zero, ignição desligada e ausência de movimento.</p>
          )}
          {control.commissioned !== false && (
            <form
              className="tracking-fields"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget,
                  values = Object.fromEntries(new FormData(form));
                form.reset();
                if (
                  !confirm(
                    (values.mode === 'inhibit' ? 'Impedir' : 'Liberar') + ' a próxima partida de ' + p.plate + '?',
                  )
                )
                  return;
                run(async () => {
                  try {
                    const r = await call('starter', { ...ids, ...values });
                    setNotice(r.result);
                  } finally {
                    await refreshLog();
                  }
                });
              }}
            >
              <label>
                Operação
                <select name="mode" required defaultValue="">
                  <option value="">Escolha</option>
                  <option disabled value="inhibit">
                    Inibição indisponível · não homologada
                  </option>
                  <option value="release">Liberar próxima partida</option>
                </select>
              </label>
              <label>
                Repita a placa {p.plate}
                <input required name="plate" autoComplete="off" />
              </label>
              <label>
                Senha do administrador
                <input required type="password" name="password" autoComplete="off" />
              </label>
              <button className="primary" disabled={busy || !canRequest}>
                Confirmar operação
              </button>
            </form>
          )}
          <p>
            Sem homologação, comandos remotos ficam desativados no Windows. Se o aparelho falhar, solicite liberação
            presencial por técnico habilitado. Registre somente após verificação física.
          </p>
          <form
            className="tracking-fields"
            onSubmit={(e) => {
              e.preventDefault();
              const values = Object.fromEntries(new FormData(e.currentTarget));
              if (!confirm('Confirma que o técnico já verificou a liberação física? Nenhum comando será enviado.'))
                return;
              e.currentTarget.reset();
              run(async () => {
                await call('manualRelease', { ...ids, ...values });
                await refreshLog();
                setNotice('Baixa presencial registrada.');
              });
            }}
          >
            <label>
              Técnico responsável
              <input required name="technician" />
            </label>
            <label>
              Motivo e referência do laudo
              <input required name="reason" />
            </label>
            <label>
              Placa verificada
              <input required name="plate" />
            </label>
            <label>
              Confirmar senha local
              <input type="password" required name="password" />
            </label>
            <button disabled={busy}>Registrar liberação presencial</button>
          </form>
          <button className="secondary" disabled={busy} onClick={() => run(refreshLog, { reload: false })}>
            Consultar auditoria
          </button>
          {log?.length === 0 && <p>Sem solicitações.</p>}
          {log?.map((entry) => (
            <p key={entry.id}>
              {new Date(entry.at).toLocaleString('pt-BR')} · {entry.actor} ·{' '}
              {entry.action === 'inhibit' ? 'Bloqueio' : entry.action === 'release' ? 'Liberação' : 'Inválida'} ·{' '}
              {entry.result} {entry.technician} {entry.reason}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
