import React, { useState } from 'react';

export function VpnAssistant({ control, auth, busy }) {
  const [draft, setDraft] = useState({
    address: '10.239.0.1',
    peer: '10.239.0.2',
    listenPort: 51820,
    endpoint: '',
    peerPublicKey: '',
  });
  const [result, setResult] = useState(null),
    [working, setWorking] = useState(false),
    [error, setError] = useState('');
  async function apply(action) {
    setWorking(true);
    setError('');
    setResult(null);
    try {
      setResult(await control.vpn(auth, action, draft));
    } catch (e) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  }
  if (!control.vpn) return null;
  return (
    <details className="tracking-settings">
      <summary>Assistente de VPN WireGuard (opcional)</summary>
      <p>
        Instale o WireGuard gratuito no servidor e no gateway remoto. Informe a chave pública do gateway, nunca sua
        chave privada. Somente a porta UDP da VPN deve ser encaminhada no roteador; a API e o banco ficam locais.
      </p>
      <form
        className="tracking-fields"
        onSubmit={(e) => {
          e.preventDefault();
          if (confirm('Criar VPN, regras locais de firewall e relay restrito ao gateway?')) void apply('install');
        }}
      >
        {[
          ['address', 'IP privado do servidor'],
          ['peer', 'IP privado do gateway'],
          ['listenPort', 'Porta UDP'],
          ['endpoint', 'Hostname ou IP público'],
          ['peerPublicKey', 'Chave pública do gateway'],
        ].map(([k, label]) => (
          <label key={k}>
            {label}
            <input
              value={draft[k]}
              type={k === 'listenPort' ? 'number' : 'text'}
              required
              disabled={working || busy}
              onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
            />
          </label>
        ))}
        <button disabled={busy || working}>Configurar VPN e relay</button>
        <button
          type="button"
          className="secondary"
          disabled={busy || working}
          onClick={() => {
            if (confirm('Desativar a VPN ArtiSys e seu relay?')) void apply('remove');
          }}
        >
          Desativar VPN provisionada
        </button>
      </form>
      {result?.peerConfiguration && (
        <>
          <p>
            VPN instalada. Complete o arquivo do gateway com a chave privada dele, importe-o e teste o primeiro
            posicionamento. Se estiver em CGNAT, use um endpoint público próprio; não há abertura automática no
            roteador.
          </p>
          <textarea
            readOnly
            aria-label="Configuração do gateway WireGuard"
            rows={10}
            value={result.peerConfiguration}
          />
        </>
      )}
      {result?.removed && <p role="status">VPN desativada.</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
