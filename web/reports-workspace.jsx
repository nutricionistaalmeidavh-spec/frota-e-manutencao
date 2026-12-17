import React, { useEffect, useState } from 'react';
import './reports-workspace.css';
import { DossierWorkspace } from './dossier-workspace.jsx';
const blank = {
  type: '',
  assetId: '',
  from: '',
  to: '',
  customerId: '',
  driverPartyId: '',
  equipmentId: '',
  category: '',
  status: '',
};
const fmt = (k, v) =>
  v == null
    ? '—'
    : typeof v === 'number'
      ? k.endsWith('Minor')
        ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v / 100)
        : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(v)
      : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)
        ? new Intl.DateTimeFormat('pt-BR', {
            timeZone: 'America/Sao_Paulo',
            dateStyle: 'short',
            timeStyle: 'short',
          }).format(new Date(v))
        : String(v);
const currentOnly = new Set(['stock-position', 'preventive-status', 'tire-history']);
const stock = new Set(['stock-position', 'stock-movement']);
function downloadFile(r) {
  const bytes = Uint8Array.from(atob(r.contentBase64), (c) => c.charCodeAt(0)),
    url = URL.createObjectURL(new Blob([bytes], { type: r.mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = r.filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function ReportsWorkspace({ backend, auth, initial }) {
  const [catalog, setCatalog] = useState(initial?.catalog ?? []),
    [issued, setIssued] = useState(initial?.issued ?? []),
    [favorites, setFavorites] = useState(initial?.favorites ?? []),
    [vehicles, setVehicles] = useState([]),
    [draft, setDraft] = useState(blank),
    [preview, setPreview] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [name, setName] = useState(''),
    [page, setPage] = useState(0),
    [customColumns, setCustomColumns] = useState([]);
  const [tab, setTab] = useState('reports');
  const canDossier = catalog.some((r) => r.type === 'vehicle-profit');
  const definition = catalog.find((r) => r.type === draft.type);
  const update = (key, value) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setPreview(null);
    setPage(0);
    setCustomColumns([]);
    setError('');
  };
  async function refresh() {
    const r = await backend.load({ screenId: 'reports', auth });
    setCatalog(r.catalog ?? []);
    setIssued(r.issued ?? []);
    setFavorites(r.favorites ?? []);
    return r;
  }
  useEffect(() => {
    let alive = true;
    Promise.all([backend.load({ screenId: 'fleet', auth }), backend.load({ screenId: 'reports', auth })])
      .then(([v, r]) => {
        if (!alive) return;
        setVehicles((v.rows ?? []).map((x) => x.payload ?? x));
        setCatalog(r.catalog ?? []);
        setIssued(r.issued ?? []);
        setFavorites(r.favorites ?? []);
        setDraft((d) => (d.type ? d : { ...d, type: r.catalog?.[0]?.type ?? '' }));
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [backend, auth]);
  async function run(action, input, callback) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await backend.action({ screenId: 'reports', action, input, auth });
      await callback?.(r);
    } catch (e) {
      setError(e.message ?? 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  }
  const selectType = (type) => {
    setDraft({ ...blank, type });
    setPreview(null);
    setPage(0);
    setCustomColumns([]);
    setError('');
  };
  const visible = preview?.columns.filter((c) => !customColumns.length || customColumns.includes(c)) ?? [];
  const chartKeys = [
    'revenueMinor',
    'expenseMinor',
    'marginMinor',
    'realizedRevenueMinor',
    'projectedRevenueMinor',
    'totalMinor',
    'productiveHours',
    'maintenanceHours',
  ].filter((k) => preview?.rows.some((r) => typeof r[k] === 'number'));
  const chartKey = chartKeys[0];
  const chartRows = preview?.rows.slice(0, 12) ?? [];
  const max = Math.max(1, ...chartRows.map((r) => Math.abs(r[chartKey] ?? 0)));
  const dimensionFields = [
    ['customerId', 'Código do cliente'],
    ['driverPartyId', 'Código do motorista'],
    ['equipmentId', 'Código do equipamento'],
    ['category', 'Categoria'],
    ['status', 'Situação'],
  ].filter(
    ([k]) =>
      definition?.columns.includes(k) ||
      (['financial-detail', 'cash-flow', 'receivables-payables', 'monthly-results'].includes(draft.type) &&
        ['category', 'status', 'equipmentId'].includes(k)) ||
      (['customer-margin', 'service-hour'].includes(draft.type) && ['customerId', 'equipmentId'].includes(k)) ||
      (draft.type === 'driver-productivity' && k === 'driverPartyId'),
  );
  return (
    <section className="content-panel reporting-center" aria-label="Central de relatórios">
      <header className="reporting-head">
        <div>
          <p className="eyebrow">CENTRAL GERENCIAL</p>
          <h2>Relatórios e exportações</h2>
          <p>Consulte os dados de origem, confira os resultados e emita arquivos localmente.</p>
        </div>
        <span className="reporting-count">{catalog.length} relatórios</span>
      </header>
      {error && (
        <p role="alert" className="reporting-error">
          {error}
        </p>
      )}
      {canDossier && (
        <div className="reporting-actions">
          <button
            type="button"
            className={tab === 'reports' ? 'primary' : 'secondary'}
            onClick={() => setTab('reports')}
          >
            Relatórios
          </button>
          <button
            type="button"
            className={tab === 'dossier' ? 'primary' : 'secondary'}
            onClick={() => setTab('dossier')}
          >
            Emissão de fichas
          </button>
        </div>
      )}
      {tab === 'dossier' && canDossier ? (
        <DossierWorkspace backend={backend} auth={auth} vehicles={vehicles} onIssued={refresh} />
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run('preview', { ...draft, columns: undefined }, (r) => {
                setPreview(r);
                setPage(0);
              });
            }}
          >
            <fieldset disabled={busy} className="reporting-filters">
              <label className="reporting-wide">
                Tipo de relatório
                <select value={draft.type} onChange={(e) => selectType(e.target.value)} required>
                  <option value="">Selecione</option>
                  {catalog.map((r) => (
                    <option key={r.type} value={r.type}>
                      {r.title}
                    </option>
                  ))}
                </select>
              </label>
              {!stock.has(draft.type) && (
                <label>
                  Veículo
                  <select value={draft.assetId} onChange={(e) => update('assetId', e.target.value)}>
                    <option value="">Todos</option>
                    {vehicles.map((v) => (
                      <option value={v.assetId} key={v.assetId}>
                        {v.plate ?? v.assetId}
                        {v.archivedAt ? ' (arquivado)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!currentOnly.has(draft.type) && (
                <>
                  <label>
                    De
                    <input
                      type="date"
                      value={draft.from}
                      onChange={(e) => update('from', e.target.value)}
                      required={['availability', 'vehicle-utilization'].includes(draft.type)}
                    />
                  </label>
                  <label>
                    Até
                    <input
                      type="date"
                      min={draft.from || undefined}
                      value={draft.to}
                      onChange={(e) => update('to', e.target.value)}
                      required={['availability', 'vehicle-utilization'].includes(draft.type)}
                    />
                  </label>
                </>
              )}
              {dimensionFields.map(([k, l]) => (
                <label key={k}>
                  {l}
                  <input value={draft[k]} onChange={(e) => update(k, e.target.value)} placeholder="Todos" />
                </label>
              ))}
            </fieldset>
            {definition?.note && <p className="reporting-note">{definition.note}</p>}
            <div className="reporting-actions">
              <button className="primary" disabled={!draft.type || busy}>
                Gerar prévia
              </button>
              {['pdf', 'xlsx', 'csv'].map((format) => (
                <button
                  type="button"
                  className="secondary"
                  key={format}
                  disabled={!draft.type || busy}
                  onClick={() =>
                    run(
                      'emit',
                      { ...draft, format, ...(customColumns.length ? { columns: customColumns } : {}) },
                      async (r) => {
                        downloadFile(r);
                        await refresh();
                      },
                    )
                  }
                >
                  {format === 'csv' ? 'Exportar CSV' : 'Baixar ' + format.toUpperCase()}
                </button>
              ))}
            </div>
          </form>
          <details className="reporting-details">
            <summary>Modelos e favoritos</summary>
            <div className="reporting-actions">
              <label>
                Nome do modelo
                <input
                  value={name}
                  maxLength={100}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: fechamento mensal"
                />
              </label>
              <button
                className="secondary"
                type="button"
                disabled={!name.trim() || !draft.type || busy}
                onClick={() =>
                  run(
                    'saveFavorite',
                    { ...draft, name, ...(customColumns.length ? { columns: customColumns } : {}) },
                    async () => {
                      setName('');
                      await refresh();
                    },
                  )
                }
              >
                Salvar filtros
              </button>
            </div>
            {favorites.map((f) => (
              <div className="reporting-favorite" key={f.id}>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setDraft({
                      ...blank,
                      ...Object.fromEntries(
                        Object.entries(f.filters)
                          .filter(([k]) => k !== 'columns')
                          .map(([k, v]) => [k, v ?? '']),
                      ),
                    });
                    setPreview(null);
                    setPage(0);
                    setCustomColumns(f.filters.columns ?? []);
                  }}
                >
                  {f.name}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => run('removeFavorite', { id: f.id }, refresh)}
                >
                  Excluir
                </button>
              </div>
            ))}
          </details>
          {preview && (
            <div className="reporting-preview">
              <h3>{preview.title}</h3>
              <p role="status">
                {preview.rowCount} registros
                {preview.truncated ? ' · prévia limitada aos primeiros 500; exportações completas' : ''}
              </p>
              <div className="reporting-kpis">
                {Object.entries(preview.totals).map(([k, v]) => (
                  <div key={k}>
                    <span>{preview.labels[k] ?? k}</span>
                    <strong
                      className={k === 'marginMinor' ? (v < 0 ? 'reporting-negative' : 'reporting-positive') : ''}
                    >
                      {fmt(k, v)}
                    </strong>
                  </div>
                ))}
              </div>
              {chartKey && chartRows.length > 1 && (
                <details className="reporting-details">
                  <summary>Comparativo visual — {preview.labels[chartKey]}</summary>
                  {chartRows.map((r, i) => (
                    <div className="reporting-bar-row" key={i}>
                      <span>{r.name ?? r.period ?? r.assetId ?? r.vehicleAssetId ?? r.id ?? i + 1}</span>
                      <div className="reporting-bar-track">
                        <div
                          className={r[chartKey] < 0 ? 'reporting-bar negative' : 'reporting-bar'}
                          style={{ width: (Math.abs(r[chartKey] ?? 0) / max) * 100 + '%' }}
                        />
                      </div>
                      <span>{fmt(chartKey, r[chartKey])}</span>
                    </div>
                  ))}
                </details>
              )}
              <details className="reporting-details">
                <summary>Colunas da prévia e exportação</summary>
                <div className="reporting-actions">
                  {preview.columns.map((c) => (
                    <label className="reporting-checkbox" key={c}>
                      <input
                        type="checkbox"
                        checked={visible.includes(c)}
                        onChange={() => {
                          const list = visible.includes(c) ? visible.filter((v) => v !== c) : [...visible, c];
                          if (list.length) setCustomColumns(list);
                        }}
                      />
                      {preview.labels[c]}
                    </label>
                  ))}
                </div>
              </details>
              <div className="reporting-table">
                <table>
                  <thead>
                    <tr>
                      {visible.map((c) => (
                        <th key={c}>{preview.labels[c]}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.slice(page * 25, (page + 1) * 25).map((r, i) => (
                      <tr key={i}>
                        {visible.map((c) => (
                          <td key={c}>{fmt(c, r[c])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="reporting-actions">
                <button type="button" className="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                  Anterior
                </button>
                <span>
                  Página {page + 1} de {Math.max(1, Math.ceil(preview.rows.length / 25))}
                </span>
                <button
                  type="button"
                  className="secondary"
                  disabled={(page + 1) * 25 >= preview.rows.length}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Próxima
                </button>
              </div>
            </div>
          )}
        </>
      )}
      <h3>Arquivos emitidos</h3>
      <div className="reporting-table">
        <table>
          <thead>
            <tr>
              <th>Relatório</th>
              <th>Formato</th>
              <th>Emissão</th>
              <th>Arquivo</th>
            </tr>
          </thead>
          <tbody>
            {issued
              .slice()
              .sort((a, b) =>
                String(b.payload?.issuedAt ?? b.issuedAt).localeCompare(String(a.payload?.issuedAt ?? a.issuedAt)),
              )
              .map((r) => {
                const p = r.payload ?? r;
                return (
                  <tr key={p.id}>
                    <td>{p.title ?? p.type}</td>
                    <td>{p.format?.toUpperCase()}</td>
                    <td>{fmt('issuedAt', p.issuedAt)}</td>
                    <td>
                      {p.downloadable ? (
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => run('download', { id: p.id }, downloadFile)}
                        >
                          Recuperar original
                        </button>
                      ) : (
                        'Emissão antiga'
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      {!issued.length && <p>Nenhum arquivo emitido.</p>}
    </section>
  );
}
