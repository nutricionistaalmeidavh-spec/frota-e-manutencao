import React, { useState } from 'react';

const day = (d) => d.toISOString().slice(0, 10);
const labels = { critical: 'Crítico', warning: 'Atenção', info: 'Informativo' };
export function AlertHistory({ search, plates, acknowledge }) {
  const [filters, setFilters] = useState({
    from: day(new Date(Date.now() - 7 * 86400000)),
    to: day(new Date()),
    assetId: '',
    text: '',
    severity: '',
  });
  const [result, setResult] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [query, setQuery] = useState(null);
  const change = (key, value) => setFilters((old) => ({ ...old, [key]: value }));
  const submit = async (offset, params = query) => {
    setBusy(true);
    setError('');
    try {
      setResult({ ...(await search({ ...params, offset, limit: 50 })), offset });
      setQuery(params);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <details>
      <summary>Consultar histórico de alertas</summary>
      <form
        className="tracking-fields"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(0, {
            ...filters,
            from: new Date(filters.from + 'T00:00:00').toISOString(),
            to: new Date(filters.to + 'T23:59:59.999').toISOString(),
          });
        }}
      >
        <label>
          Alertas de
          <input type="date" required value={filters.from} onChange={(e) => change('from', e.target.value)} />
        </label>
        <label>
          Alertas até
          <input type="date" required value={filters.to} onChange={(e) => change('to', e.target.value)} />
        </label>
        <label>
          Veículo
          <select value={filters.assetId} onChange={(e) => change('assetId', e.target.value)}>
            <option value="">Todos</option>
            {[...plates].map(([id, plate]) => (
              <option key={id} value={id}>
                {plate}
              </option>
            ))}
          </select>
        </label>
        <label>
          Severidade
          <select value={filters.severity} onChange={(e) => change('severity', e.target.value)}>
            <option value="">Todas</option>
            {Object.entries(labels).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Buscar
          <input value={filters.text} maxLength={120} onChange={(e) => change('text', e.target.value)} />
        </label>
        <button disabled={busy}>Consultar alertas</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <p role="status">
            {result.total} alertas encontrados{' '}
            {result.truncated && '· limite de 5 mil registros consultados; reduza o período.'}
          </p>
          {result.rows.map((x) => (
            <p key={x.id}>
              <strong>{labels[x.severity]}</strong> · {new Date(x.at).toLocaleString('pt-BR')} ·{' '}
              {plates.get(x.assetId) ?? x.assetId} · {x.alert}{' '}
              {x.ack
                ? '· Visto por ' + x.ack.by
                : acknowledge && (
                    <button
                      disabled={busy}
                      onClick={async () => {
                        await acknowledge(x);
                        await submit(result.offset);
                      }}
                    >
                      Reconhecer
                    </button>
                  )}
            </p>
          ))}
          <button
            type="button"
            disabled={busy || !result.offset}
            onClick={() => submit(Math.max(0, result.offset - 50))}
          >
            Anterior
          </button>
          <button
            type="button"
            disabled={busy || result.offset + 50 >= result.total}
            onClick={() => submit(result.offset + 50)}
          >
            Próxima
          </button>
        </>
      )}
    </details>
  );
}
