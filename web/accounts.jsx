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
            <option value="driver">Motorista</option>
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
      <DriverAssignments {...{ backend, auth, data, reload }} />
      <WriteAudit backend={backend} auth={auth} initial={data?.auditWrites} />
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
      <h2>Laudos técnicos</h2>
      <p>
        Instalação <code>{data.signed.installation}</code>
      </p>
      <p>Um laudo registrado não habilita comandos de partida.</p>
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
        <input type="hidden" name="kind" value="inspection" />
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

function WriteAudit({ backend, auth, initial }) {
  const [page, setPage] = useState(null),
    [error, setError] = useState('');
  const d = page ?? initial;
  if (!d) return null;
  async function load(offset) {
    try {
      const r = await backend.load({ screenId: 'settings', auth, context: { audit: { offset, limit: d.limit } } });
      setPage(r.auditWrites);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <details>
      <summary>Auditoria de gravações ({d.total})</summary>
      {d.rows.map((r) => (
        <p key={r.sequence}>
          {new Date(r.at).toLocaleString('pt-BR')} · {r.actor.username} ({r.actor.roles?.join(', ') || 'sistema'}) ·{' '}
          {r.actor.origin} · {r.operation} {r.collection} / {r.id} · v{r.version}
        </p>
      ))}
      <button
        className="secondary"
        type="button"
        disabled={!d.offset}
        onClick={() => load(Math.max(0, d.offset - d.limit))}
      >
        Anterior
      </button>{' '}
      <button
        className="secondary"
        type="button"
        disabled={d.offset + d.limit >= d.total}
        onClick={() => load(d.offset + d.limit)}
      >
        Próxima
      </button>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

function DriverAssignments({ backend, auth, data, reload }) {
  const [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const users = (data?.accounts ?? []).filter((u) => u.roles.includes('driver'));
  if (!users.length) return null;
  const d = data.driverAssignments ?? {};
  return (
    <details>
      <summary>Vincular conta de motorista</summary>
      {(d.assignments ?? []).map((a) => (
        <p key={a.userId}>
          {users.find((u) => u.id === a.userId)?.username ?? 'Conta'} ·{' '}
          {(d.drivers ?? []).find((v) => v.partyId === a.driverPartyId)?.name ?? a.driverPartyId ?? 'Sem vínculo'}
        </p>
      ))}
      <form
        className="field-grid"
        onSubmit={async (e) => {
          e.preventDefault();
          const input = Object.fromEntries(new FormData(e.currentTarget));
          setBusy(true);
          try {
            await backend.action({ screenId: 'settings', action: 'assignDriver', input, auth });
            setMessage('Vínculo atualizado.');
            reload();
          } catch (e) {
            setMessage(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Conta
          <select name="userId" required>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.username}
              </option>
            ))}
          </select>
        </label>
        <label>
          Motorista
          <select name="driverPartyId">
            <option value="">Sem vínculo</option>
            {(d.drivers ?? [])
              .filter((v) => v.status !== 'inactive')
              .map((v) => (
                <option key={v.partyId} value={v.partyId}>
                  {v.name}
                </option>
              ))}
          </select>
        </label>
        <button disabled={busy}>Salvar vínculo</button>
      </form>
      <p role="status">{message}</p>
    </details>
  );
}
