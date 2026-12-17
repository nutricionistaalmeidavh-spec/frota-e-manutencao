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

export function SignedDocuments({ data, auth, backend, reload }) {
  const [notice, setNotice] = useState('');
  if (!data?.signed) return null;
  return (
    <section className="content-panel accounts">
      <h2>Ativação offline e laudos</h2>
      <p>
        Instalação <code>{data.signed.installation}</code>
      </p>
      <p>O núcleo funciona sem ativação comercial. Um laudo registrado não habilita comandos de partida.</p>
      {data.signed.records.map((r) => (
        <p key={r.id}>
          {r.id} ·{' '}
          {r.valid ? 'Assinatura verificada · ' + r.name : 'Não validado. Confira a conexão, a validade e o vínculo.'}
        </p>
      ))}
      <form
        className="field-grid"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget,
            { kind, file } = Object.fromEntries(new FormData(form));
          try {
            if (!file.size || file.size > 65536) throw Error('Use um documento JSON de até 64 KB.');
            const document = JSON.parse(await file.text());
            await backend.action({ screenId: 'settings', action: 'signedDocument', input: { kind, document }, auth });
            setNotice('Documento validado e registrado.');
            form.reset();
            reload();
          } catch (err) {
            setNotice(err.message);
          }
        }}
      >
        <label>
          Documento
          <select name="kind">
            <option value="license">Licença local</option>
            <option value="inspection">Laudo técnico</option>
          </select>
        </label>
        <label>
          Arquivo assinado
          <input type="file" name="file" accept=".json" required />
        </label>
        <button className="secondary">Validar assinatura</button>
      </form>
      <p role="status">{notice}</p>
    </section>
  );
}
