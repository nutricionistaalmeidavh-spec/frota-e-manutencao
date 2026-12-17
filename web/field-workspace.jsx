import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createFieldQueue } from './field-queue.mjs';
import './v2-workspaces.css';
const time = (v) => (v ? new Date(v).toLocaleString('pt-BR') : '—');
const localTime = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const states = { available: 'Disponível', busy: 'Em operação', blocked: 'Bloqueado' };
const kinds = { service: 'Serviço externo', maintenance: 'Manutenção', freight: 'Frete' };
export function FieldWorkspace({ backend, auth, initial }) {
  const [data, setData] = useState(initial ?? null),
    [asset, setAsset] = useState(''),
    [templateId, setTemplateId] = useState(''),
    [answers, setAnswers] = useState({}),
    [notes, setNotes] = useState(''),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState([]),
    [model, setModel] = useState({ id: '', title: '', items: [{ id: '', label: '', critical: false }] }),
    [job, setJob] = useState(''),
    [start, setStart] = useState(localTime),
    [end, setEnd] = useState(localTime),
    [executionNote, setExecutionNote] = useState('');
  const queue = useMemo(() => (auth?.userId ? createFieldQueue({ scope: auth.userId }) : null), [auth?.userId]);
  const canWrite = auth.roles?.some((r) => ['admin', 'fleet-manager', 'operator'].includes(r)),
    canConfigure = auth.roles?.some((r) => ['admin', 'fleet-manager'].includes(r));
  const lock = useRef(false);
  const read = async () => {
    const result = await backend.load({ screenId: 'field', auth });
    setData(result);
    return result;
  };
  useEffect(() => {
    if (initial) setData(initial);
  }, [initial]);
  useEffect(() => {
    try {
      setPending(queue?.list() ?? []);
    } catch (e) {
      setError(e.message);
    }
  }, [queue]);
  async function flush() {
    if (!queue || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const results = await queue.flush((p) =>
        backend.action({ screenId: 'field', action: p.queueAction ?? 'submit', input: p, auth }),
      );
      setPending(queue.list());
      const failed = results.find((r) => !r.ok);
      if (failed) setError('Envio pendente: ' + failed.error);
      else if (results.length) setMessage('Registros sincronizados com sucesso.');
      if (!failed) await read();
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    const sync = () => {
      if (queue?.list().length) void flush();
    };
    window.addEventListener('online', sync);
    return () => window.removeEventListener('online', sync);
  }, [queue, backend, auth]);
  const templates = data?.templates ?? [],
    vehicles = data?.vehicles ?? [],
    jobs = data?.jobs ?? [],
    selected = templates.find((t) => t.id === templateId);
  const queueSubmission = (payload) => {
    if (!queue) throw Error('Entre novamente para identificar o operador.');
    queue.enqueue(payload);
    setPending(queue.list());
    setMessage('Registro salvo neste dispositivo. Aguardando confirmação do servidor.');
    void flush();
  };
  const submit = (e) => {
    e.preventDefault();
    setError('');
    try {
      if (!selected || !asset) throw Error('Escolha veículo e modelo.');
      if (selected.items.some((x) => !answers[x.id])) throw Error('Responda todos os itens.');
      if (Object.values(answers).includes('fail') && !notes.trim()) throw Error('Descreva a reprovação.');
      queueSubmission({
        queueAction: 'submit',
        id: crypto.randomUUID(),
        assetId: asset,
        templateId,
        templateVersion: selected.version,
        answers,
        notes,
        capturedAt: new Date().toISOString(),
      });
      setAnswers({});
      setNotes('');
    } catch (e) {
      setError(e.message);
    }
  };
  const log = (e) => {
    e.preventDefault();
    setError('');
    try {
      const j = jobs.find((x) => x.kind + ':' + x.id === job);
      if (!j) throw Error('Selecione uma atividade.');
      const startedAt = new Date(start).toISOString(),
        endedAt = new Date(end).toISOString();
      if (endedAt <= startedAt || !executionNote.trim()) throw Error('Informe intervalo e relato.');
      queueSubmission({
        queueAction: 'logExecution',
        id: crypto.randomUUID(),
        jobId: j.id,
        jobKind: j.kind,
        startedAt,
        endedAt,
        notes: executionNote,
      });
      setExecutionNote('');
    } catch (e) {
      setError(e.message);
    }
  };
  async function saveTemplate(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await backend.action({ screenId: 'field', action: 'saveTemplate', input: model, auth });
      await read();
      setModel({ id: '', title: '', items: [{ id: '', label: '', critical: false }] });
      setMessage('Modelo salvo.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const editItem = (i, patch) =>
    setModel((m) => ({ ...m, items: m.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  return (
    <section className="content-panel v2-workspace">
      <header>
        <h2>Operação em campo</h2>
        <p>Checklists, disponibilidade e relatos de execução. Os registros enviados são imutáveis.</p>
      </header>
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="notice notice-success">
          {message}
        </p>
      )}
      <div className="v2-toolbar">
        <button className="secondary" disabled={busy} onClick={() => read().catch((e) => setError(e.message))}>
          Atualizar operação
        </button>
        <button className="primary" disabled={busy || !pending.length} onClick={flush}>
          Sincronizar {pending.length} pendência(s)
        </button>
      </div>
      {pending.length > 0 && (
        <section>
          <h3>Fila local</h3>
          <p>
            Os dados ficam neste navegador até o envio. Não limpe os dados do site. A sincronização exige uma sessão
            válida.
          </p>
          {pending.map((x) => (
            <div key={x.payload.id} className="v2-entry">
              <span>
                {x.payload.queueAction === 'logExecution' ? 'Relato' : 'Checklist'} · {time(x.queuedAt)}{' '}
                {x.error ? ' · ' + x.error : ''}
              </span>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  if (confirm('Descartar o registro local não confirmado?')) {
                    queue.discard(x.payload.id);
                    setPending(queue.list());
                  }
                }}
              >
                Descartar
              </button>
            </div>
          ))}
        </section>
      )}
      <div className="v2-grid">
        {Object.entries(states).map(([key, label]) => (
          <div className="v2-stat" key={key}>
            <span>{label}</span>
            <strong>{vehicles.filter((v) => v.state === key).length}</strong>
          </div>
        ))}
      </div>
      <section>
        <h3>Disponibilidade da frota</h3>
        <div className="v2-list">
          {vehicles.map((v) => (
            <div className="v2-entry" key={v.assetId}>
              <div>
                <strong>
                  {v.plate} · {v.assetId}
                </strong>
                <p>{v.reasons.join(' · ') || states[v.state]}</p>
              </div>
              <span className="v2-state" data-state={v.state}>
                {states[v.state]}
              </span>
            </div>
          ))}
        </div>
        {!vehicles.length && <p>Nenhum veículo cadastrado.</p>}
      </section>
      {canWrite && (
        <form className="v2-form" onSubmit={submit}>
          <h3>Checklist de campo</h3>
          <label>
            Veículo
            <select required value={asset} onChange={(e) => setAsset(e.target.value)}>
              <option value="">Selecione</option>
              {vehicles
                .filter((v) => !v.reasons.includes('Veículo arquivado'))
                .map((v) => (
                  <option key={v.assetId} value={v.assetId}>
                    {v.plate} · {v.assetId}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Modelo
            <select
              required
              value={templateId}
              onChange={(e) => {
                setTemplateId(e.target.value);
                setAnswers({});
              }}
            >
              <option value="">Selecione</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
          {selected?.items.map((i) => (
            <fieldset key={i.id}>
              <legend>
                {i.label}
                {i.critical ? ' (crítico)' : ''}
              </legend>
              <div className="v2-toolbar">
                {[['pass', 'Aprovado'], ['fail', 'Reprovado'], ...(!i.critical ? [['na', 'Não se aplica']] : [])].map(
                  ([value, label]) => (
                    <label className="v2-choice" key={value}>
                      <input
                        type="radio"
                        name={'answer-' + i.id}
                        checked={answers[i.id] === value}
                        onChange={() => setAnswers((a) => ({ ...a, [i.id]: value }))}
                        required
                      />
                      {label}
                    </label>
                  ),
                )}
              </div>
            </fieldset>
          ))}
          <label>
            Observações
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
          </label>
          <button className="primary" disabled={busy || !selected || !asset}>
            Registrar checklist
          </button>
        </form>
      )}
      <section>
        <h3>Atividades em andamento e autorizadas</h3>
        {jobs.map((j) => (
          <div className="v2-entry" key={j.kind + ':' + j.id}>
            <div>
              <strong>{j.title}</strong>
              <p>
                {kinds[j.kind]} · {j.assetId ?? 'Sem veículo'} · {j.operator ?? j.driver ?? ''}
              </p>
            </div>
            <span>{j.status === 'authorized' ? 'Autorizada' : 'Em andamento'}</span>
          </div>
        ))}
        {!jobs.length && <p>Nenhuma atividade aberta.</p>}
      </section>
      {canWrite && (
        <form className="v2-form" onSubmit={log}>
          <h3>Relato de execução</h3>
          <p>Registra horas e evidências textuais; não conclui nem fatura automaticamente uma ordem.</p>
          <label>
            Atividade
            <select required value={job} onChange={(e) => setJob(e.target.value)}>
              <option value="">Selecione</option>
              {jobs
                .filter((j) => ['in-progress', 'in-transit'].includes(j.status))
                .map((j) => (
                  <option key={j.kind + ':' + j.id} value={j.kind + ':' + j.id}>
                    {j.title} · {j.assetId}
                  </option>
                ))}
            </select>
          </label>
          <div className="v2-grid">
            <label>
              Início
              <input required type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label>
              Fim
              <input required type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          <label>
            Relato
            <textarea
              required
              maxLength={2000}
              value={executionNote}
              onChange={(e) => setExecutionNote(e.target.value)}
            />
          </label>
          <button className="primary" disabled={busy || !job}>
            Registrar execução
          </button>
        </form>
      )}
      <section>
        <h3>Últimos relatos recebidos</h3>
        {(data?.execution ?? []).map((x) => (
          <div className="v2-entry" key={x.id}>
            <div>
              <strong>
                {x.jobId} · {x.workedHours.toFixed(2)} h
              </strong>
              <p>{x.notes}</p>
              <small>
                {time(x.startedAt)} — {time(x.endedAt)}
              </small>
            </div>
          </div>
        ))}
      </section>
      {canConfigure && (
        <details>
          <summary>Configurar modelos de checklist</summary>
          <div className="v2-toolbar">
            {templates.map((t) => (
              <button
                className="secondary"
                key={t.id}
                onClick={() => setModel({ id: t.id, title: t.title, items: t.items, expectedVersion: t.version })}
              >
                {t.title}
              </button>
            ))}
            <button
              className="secondary"
              onClick={() => setModel({ id: '', title: '', items: [{ id: '', label: '', critical: false }] })}
            >
              Novo modelo
            </button>
          </div>
          <form className="v2-form" onSubmit={saveTemplate}>
            <label>
              Código
              <input
                required
                readOnly={model.expectedVersion != null}
                value={model.id}
                onChange={(e) => setModel((m) => ({ ...m, id: e.target.value }))}
              />
            </label>
            <label>
              Título
              <input
                required
                value={model.title}
                onChange={(e) => setModel((m) => ({ ...m, title: e.target.value }))}
              />
            </label>
            {model.items.map((i, n) => (
              <div className="v2-entry" key={n}>
                <label>
                  Código do item
                  <input required value={i.id} onChange={(e) => editItem(n, { id: e.target.value })} />
                </label>
                <label>
                  Item
                  <input required value={i.label} onChange={(e) => editItem(n, { label: e.target.value })} />
                </label>
                <label className="v2-choice">
                  <input
                    type="checkbox"
                    checked={i.critical}
                    onChange={(e) => editItem(n, { critical: e.target.checked })}
                  />
                  Crítico
                </label>
                <button
                  type="button"
                  className="secondary"
                  disabled={model.items.length === 1}
                  onClick={() => setModel((m) => ({ ...m, items: m.items.filter((_, k) => k !== n) }))}
                >
                  Remover
                </button>
              </div>
            ))}
            <div className="v2-toolbar">
              <button
                type="button"
                className="secondary"
                disabled={model.items.length >= 50}
                onClick={() => setModel((m) => ({ ...m, items: [...m.items, { id: '', label: '', critical: false }] }))}
              >
                Adicionar item
              </button>
              <button className="primary" disabled={busy}>
                Salvar modelo
              </button>
            </div>
          </form>
        </details>
      )}
    </section>
  );
}
