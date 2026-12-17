import React, { useState } from 'react';
export function Accounts({ backend, auth, data, reload }) {
  const [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget,
      input = Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      const result = await backend.action({ screenId: 'settings', action: 'account', auth, input });
      setMessage(result.code ? 'Guarde o código de uso único em local seguro: ' + result.code : 'Conta atualizada.');
      form.reset();
      reload();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="content-panel accounts">
      <h2>Contas e recuperação local</h2>
      {data?.accounts?.map((u) => (
        <p key={u.id}>
          {u.username} · {u.roles.join(', ')} · {u.active ? 'Ativo' : 'Inativo'}
        </p>
      ))}
      <form className="field-grid" onSubmit={submit}>
        <label>
          Operação
          <select name="op">
            <option value="create">Criar conta</option>
            <option value="role">Alterar perfil</option>
            <option value="reset">Redefinir senha</option>
            <option value="toggle">Desativar ou reativar</option>
            <option value="recovery">Gerar meu código com senha atual</option>
          </select>
        </label>
        <label>
          Usuário
          <input name="username" required autoComplete="off" />
        </label>
        <label>
          Perfil
          <select name="role">
            <option value="operator">Operador</option>
            <option value="viewer">Consulta</option>
            <option value="fleet-manager">Gestor</option>
            <option value="admin">Administrador</option>
          </select>
        </label>
        <label>
          Senha para a operação
          <input name="password" type="password" autoComplete="new-password" />
        </label>
        <button disabled={busy} className="secondary">
          Aplicar à conta
        </button>
      </form>
      <p role="status" onClick={() => setMessage('')}>
        {message}
      </p>
      <details>
        <summary>Últimas ações</summary>
        {data?.audit?.map((a, i) => (
          <p key={i}>
            {new Date(a.at).toLocaleString('pt-BR')} · {a.username} · {a.origin} · {a.screen} / {a.action} {a.target}
          </p>
        ))}
      </details>
    </section>
  );
}
