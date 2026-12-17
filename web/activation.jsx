import React, { useEffect, useState } from 'react';

export function Activation({ children }) {
  const api = window.artisys?.license;
  const [active, setActive] = useState(!api),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!api) return;
    let live = true;
    async function refresh() {
      try {
        const state = await api.status();
        if (live) setActive(state.active);
      } catch {
        if (live) {
          setActive(false);
          setError('Falha ao consultar o comprovante local. Verifique a proteção do Windows.');
        }
      }
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [api]);
  if (active) return children;
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setActive((await api.activate(Object.fromEntries(new FormData(event.currentTarget)))).active);
    } catch (e) {
      setError(e.message.split('Error: ').pop());
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-layout">
      <section className="auth-hero">
        <span className="brand-glyph">A</span>
        <p className="eyebrow">ARTISYS · FROTA</p>
        <h1>Ative sua licença</h1>
        <p>
          Use o e-mail informado na compra. Depois da ativação, você pode trabalhar offline enquanto a licença estiver
          válida.
        </p>
      </section>
      <form className="login-card" onSubmit={submit}>
        <h2>Central ArtiSys</h2>
        <label>
          E-mail da licença
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Código de ativação
          <input
            name="code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            autoComplete="one-time-code"
            maxLength={6}
            required
          />
        </label>
        <p>O código vale por 48 horas e só pode ser usado uma vez. Para reativar, solicite outro à ArtiSys.</p>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Verificando…' : 'Ativar Frota'}
        </button>
      </form>
    </div>
  );
}
