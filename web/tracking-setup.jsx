import React, { useState } from 'react';
import { VpnAssistant } from './vpn-assistant.jsx';

/** Instalação, conexão, portas, diagnóstico e manutenção do serviço GPS. Só para administrador no desktop. */
export function TrackingSetup({ status, control, auth, busy, run, setNotice }) {
  const [token, setToken] = useState(''),
    [publicUrl, setPublicUrl] = useState(''),
    [diagnosis, setDiagnosis] = useState(null);
  const serviceAction = (action) => run(() => control.service(auth, action));
  return (
    <details className="tracking-settings" open={!status.configured ? true : undefined}>
      <summary>Configuração do rastreamento</summary>
      <VpnAssistant control={control} auth={auth} busy={busy} />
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
        Em instalação nova, aguarde a configuração automática. Para servidor existente, use uma conta sem administração,
        com comandos restritos. Nunca exponha a porta 8082.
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
            Ative GT06 e Teltonika e configure a VPN antes de liberar as portas 5023 e 5027. Aceita um IP de origem. Não
            expõe o painel.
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
      <details>
        <summary>Assistente de conectividade externa</summary>
        <p>
          Celular: use a rede local ou HTTPS no ingresso 5055. Rastreadores TCP precisam de rota privada até a entrada
          do protocolo; o túnel HTTP não encaminha TCP de aparelhos comuns.
        </p>
        <ol>
          <li>
            No roteador, confira o IPv4 WAN. Se começa com 100.64 a 100.127, há indício de CGNAT; endereços privados
            também indicam NAT anterior. Um IP público não garante porta acessível.
          </li>
          <li>
            Em CGNAT, configure um WireGuard próprio com um encaminhador alcançável pela operadora (VPS opcional). Use
            IPs privados estáticos para o encaminhador e este servidor.
          </li>
          <li>
            Libere no firewall somente o tráfego da VPN e os protocolos selecionados. Nunca exponha painel, PostgreSQL
            ou credenciais.
          </li>
          <li>
            Use Diagnosticar GPS e confirme a primeira posição válida do aparelho. Teste de porta local não equivale à
            comunicação externa.
          </li>
        </ol>
        {diagnosis?.interfaces?.map((i) => (
          <p key={i.name + i.address}>
            {i.name} · {i.address} · {i.kind}
          </p>
        ))}
        {diagnosis && <p>Dispositivos habilitados sem primeira posição válida: {diagnosis.pending ?? '—'}</p>}
      </details>
      <p>
        URL atual: {status.publicUrl || 'não definida'}. Cloudflare opcional: crie um túnel exclusivo com origem HTTP
        127.0.0.1:5055, sem cache ou desafio interativo; use rate limit por IP. Nunca publique o painel.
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
        <button className="secondary" disabled={busy} onClick={() => serviceAction('retention-schedule')}>
          Agendar retenção semanal
        </button>
        <button className="secondary" disabled={busy} onClick={() => serviceAction('retention-disable')}>
          Desativar retenção agendada
        </button>
      </div>
    </details>
  );
}
