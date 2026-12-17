import React from 'react';

/** Primeiro acesso do celular: código gerado no computador. */
export function PairingScreen({ submitPair, pairCode, setPairCode, error, busy }) {
  return (
    <div className="auth-layout">
      <section className="auth-hero">
        <span className="brand-glyph">A</span>
        <p className="eyebrow">ARTISYS · ACESSO MOVEL</p>
        <h1>Conecte ao Frota no computador.</h1>
        <p>O Windows precisa estar ligado e na mesma rede Wi-Fi que este celular.</p>
      </section>
      <form className="login-card" onSubmit={submitPair}>
        <p className="eyebrow">PAREAMENTO SEGURO</p>
        <h2>Digite o código do computador</h2>
        <p>
          Abra Configurações → Acesso pelo celular no Frota do Windows e copie o código de oito dígitos. Confira o
          certificado HTTPS antes de informar sua senha.
        </p>
        <label>
          Código temporário
          <input
            data-testid="mobile-pair-input"
            inputMode="numeric"
            pattern="[0-9]{8}"
            maxLength={8}
            required
            autoComplete="one-time-code"
            value={pairCode}
            onChange={(e) => setPairCode(e.target.value.replace(/\D/g, ''))}
          />
        </label>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy} type="submit">
          {busy ? 'Conectando…' : 'Conectar celular'}
        </button>
      </form>
    </div>
  );
}
/** Entrada, criação do administrador e recuperação de acesso. */
export function LoginScreen({
  authenticate,
  hasUsers,
  credentials,
  setCredentials,
  error,
  busy,
  backend,
  setBusy,
  setError,
}) {
  return (
    <div className="auth-layout">
      <section className="auth-hero">
        <span className="brand-glyph">A</span>
        <p className="eyebrow">ARTISYS · GESTÃO LOCAL</p>
        <h1>Sua frota sob controle, do pátio à manutenção.</h1>
        <p>Veículos, ordens de serviço, peças e custos no mesmo fluxo de trabalho.</p>
        <div className="hero-proof">
          <span>Dados locais</span>
          <span>Sem assinatura obrigatória</span>
        </div>
      </section>
      <form className="login-card" onSubmit={authenticate}>
        <p className="eyebrow">ACESSO AO SISTEMA</p>
        <h2>{hasUsers ? 'Entre na sua operação' : 'Configure seu administrador'}</h2>
        <p>
          {hasUsers
            ? 'Use o usuário e a senha cadastrados neste computador.'
            : 'O primeiro acesso cria a conta administradora neste dispositivo.'}
        </p>
        <label>
          Usuário
          <input
            data-testid="username"
            autoComplete="username"
            value={credentials.username}
            onChange={(e) => setCredentials({ ...credentials, username: e.target.value })}
            required
          />
        </label>
        <label>
          Senha
          <input
            data-testid="password"
            type="password"
            minLength="8"
            autoComplete={hasUsers ? 'current-password' : 'new-password'}
            value={credentials.password}
            onChange={(e) => setCredentials({ ...credentials, password: e.target.value })}
            required
          />
        </label>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" data-testid="auth-submit" disabled={busy}>
          {busy ? 'Aguarde…' : hasUsers ? 'Entrar' : 'Criar administrador e entrar'}
        </button>
        {hasUsers && backend?.recover && (
          <details>
            <summary>Recuperar acesso</summary>
            <p>Informe o usuário e a nova senha acima. Use o código gerado em Configurações.</p>
            <label>
              Código de recuperação
              <input type="password" autoComplete="off" name="recoveryCode" />
            </label>
            <button
              type="button"
              disabled={busy}
              className="secondary"
              onClick={async (e) => {
                const code = e.currentTarget.form.elements.recoveryCode;
                setBusy(true);
                try {
                  await backend.recover({ ...credentials, code: code.value.trim() });
                  code.value = '';
                  setCredentials({ ...credentials, password: '' });
                  setError('Senha alterada. Entre novamente.');
                } catch (e) {
                  setError(e.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Redefinir senha
            </button>
          </details>
        )}
        <small>
          {globalThis.__ARTISYS_REMOTE__
            ? 'Os dados permanecem no computador Windows. O celular requer a mesma rede Wi-Fi.'
            : 'O armazenamento da versão desktop permanece neste computador.'}
        </small>
      </form>
    </div>
  );
}
