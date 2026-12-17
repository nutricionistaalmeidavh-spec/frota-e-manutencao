import React, { useMemo, useState } from 'react';
import { readCsvRows } from '../src/fleet-import.js';
import { brl } from './record-format.js';
import { HelpTip, ImportSteps, summarizeImport } from './ux.jsx';

/** Estado da importação. Fica no aplicativo para não perder o arquivo ao trocar de tela. */
export function useFleetImport({ backend, auth, busy, setBusy, setError, onImported }) {
  const [importKind, setImportKind] = useState('fleet'),
    [importMapping, setImportMapping] = useState({}),
    [importCsv, setImportCsv] = useState(''),
    [importResult, setImportResult] = useState(null),
    [previewedCsv, setPreviewedCsv] = useState(null),
    [importAsset, setImportAsset] = useState('');
  const importHeaders = useMemo(() => {
    try {
      return readCsvRows(importCsv)[0] ?? [];
    } catch {
      return [];
    }
  }, [importCsv]);
  const importFields = {
    fleet: ['codigo', 'placa', 'km', 'horimetro'],
    fuelings: ['litros', 'data', 'valor', 'preco', 'km', 'posto', 'veiculo', 'codigo'],
    maintenance: ['servico', 'data', 'custo', 'km', 'veiculo', 'codigo'],
    expenses: ['servico', 'data', 'custo', 'vencimento', 'pagamento', 'forma', 'categoria', 'veiculo', 'codigo'],
  }[importKind];
  const importRows = useMemo(() => {
    try {
      return readCsvRows(importCsv);
    } catch {
      return [];
    }
  }, [importCsv]);
  const importSummary = useMemo(() => summarizeImport(importRows), [importRows]);
  async function runFleetImport(action) {
    if (busy || !importCsv.trim()) return;
    if (action === 'apply' && (previewedCsv !== importCsv || !importResult?.rows?.some((x) => x.status === 'ready')))
      return;
    if (action === 'apply' && !window.confirm('Importar somente linhas válidas, sem substituir registros existentes?'))
      return;
    setBusy(true);
    setError('');
    try {
      const result = await backend.action({
        screenId: 'fleet-import',
        action,
        input: { csv: importCsv, kind: importKind, mapping: importMapping, defaultAssetId: importAsset },
        auth,
      });
      setImportResult(result);
      setPreviewedCsv(action === 'preview' ? importCsv : null);
      if (action === 'apply') onImported();
    } catch (e) {
      setError(e.message);
      setPreviewedCsv(null);
    } finally {
      setBusy(false);
    }
  }
  return {
    importCsv,
    previewedCsv,
    importResult,
    importKind,
    setImportKind,
    setImportMapping,
    setImportResult,
    setPreviewedCsv,
    importAsset,
    setImportAsset,
    setImportCsv,
    importHeaders,
    importFields,
    importMapping,
    runFleetImport,
    importSummary,
  };
}

export function FleetImportScreen({ wizard, busy, vehicles, setError }) {
  const {
    importCsv,
    previewedCsv,
    importResult,
    importKind,
    setImportKind,
    setImportMapping,
    setImportResult,
    setPreviewedCsv,
    importAsset,
    setImportAsset,
    setImportCsv,
    importHeaders,
    importFields,
    importMapping,
    runFleetImport,
    importSummary,
  } = wizard;
  return (
    <section className="content-panel import-wizard">
      <ImportSteps
        hasFile={!!importCsv.trim()}
        hasPreview={previewedCsv === importCsv && !!importResult}
        imported={importResult?.imported != null}
      />
      <div className="import-grid">
        <div className="import-main">
          <label>
            <span>
              O que você vai importar{' '}
              <HelpTip
                text={
                  'Colunas reconhecidas: ' +
                  {
                    fleet: 'código, placa, km, horímetro',
                    fuelings: 'data, litros e valor total ou preço por litro (opcionais: km, posto, veículo, código)',
                    maintenance: 'serviço, data, valor (opcionais: km, veículo, código)',
                    expenses:
                      'descrição, data, valor (opcionais: vencimento, pagamento, forma, categoria, veículo, código)',
                  }[importKind] +
                  '. Todas as abas do arquivo entram juntas; título e logotipo acima do cabeçalho são ignorados.'
                }
              />
            </span>
            <select
              value={importKind}
              disabled={busy}
              onChange={(e) => {
                setImportKind(e.target.value);
                setImportMapping({});
                setImportResult(null);
                setPreviewedCsv(null);
              }}
            >
              <option value="fleet">Veículos</option>
              <option value="fuelings">Abastecimentos</option>
              <option value="maintenance">Manutenções antigas</option>
              <option value="expenses">Despesas gerais e pagamentos</option>
            </select>
          </label>
          {importKind !== 'fleet' && (
            <label>
              <span>
                De qual caminhão é esta planilha?{' '}
                <HelpTip text="Escolha o caminhão quando o arquivo for de um veículo só. Se a planilha tiver uma coluna com o veículo, deixe em Detectar pela planilha." />
              </span>
              <select
                value={importAsset}
                disabled={busy}
                onChange={(e) => {
                  setImportAsset(e.target.value);
                  setImportResult(null);
                  setPreviewedCsv(null);
                }}
              >
                <option value="">Detectar pela planilha</option>
                {vehicles.map((v) => (
                  <option key={v.assetId} value={v.assetId}>
                    {(v.plate ?? '') + ' · ' + v.assetId}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="drop-zone">
            <strong>
              {importCsv.trim()
                ? 'Arquivo carregado — escolha outro para trocar'
                : 'Escolha o arquivo do Excel (.xlsx) ou CSV'}
            </strong>
            <small>Até 1.000 linhas por vez. Registros já existentes não são substituídos.</small>
            <input
              type="file"
              accept=".xlsx,.csv,text/csv"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  setError('');
                  if (file.size > 5 * 1024 * 1024) throw Error('Arquivo acima de 5 MB.');
                  const csv = file.name.toLowerCase().endsWith('.xlsx')
                    ? await (await import('./spreadsheet-import.mjs')).xlsxToCsv(file)
                    : await file.text();
                  if (csv.length > 100000) throw Error('Divida a planilha em lotes menores (100 mil caracteres).');
                  setImportCsv(csv);
                  setImportMapping({});
                  setImportResult(null);
                  setPreviewedCsv(null);
                } catch (error) {
                  setError(error.message);
                  setImportCsv('');
                  setImportResult(null);
                  setPreviewedCsv(null);
                }
              }}
            />
          </label>
          <details className="advanced">
            <summary>Avançado: escolher colunas manualmente ou colar CSV</summary>
            {importHeaders.length > 0 && (
              <div className="field-grid">
                {importFields.map((key) => (
                  <label key={key}>
                    Coluna para {key}
                    <select
                      value={importMapping[key] ?? ''}
                      disabled={busy}
                      onChange={(e) => {
                        setImportMapping((m) => ({ ...m, [key]: e.target.value || undefined }));
                        setImportResult(null);
                        setPreviewedCsv(null);
                      }}
                    >
                      <option value="">Detectar automaticamente</option>
                      {importHeaders.map((h, i) => (
                        <option key={i} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
            <label>
              Conteúdo CSV
              <textarea
                rows={6}
                value={importCsv}
                disabled={busy}
                onChange={(e) => {
                  setImportCsv(e.target.value);
                  setImportResult(null);
                  setPreviewedCsv(null);
                }}
              />
            </label>
          </details>
          <div className="panel-actions">
            <button
              className="secondary"
              disabled={busy || !importCsv.trim()}
              onClick={() => runFleetImport('preview')}
            >
              Conferir linhas
            </button>
            <button
              className="primary"
              disabled={busy || previewedCsv !== importCsv || !importResult?.rows?.some((x) => x.status === 'ready')}
              onClick={() => runFleetImport('apply')}
            >
              Importar válidos
            </button>
          </div>
        </div>
        <aside className="import-summary" aria-live="polite">
          <h3>O que foi reconhecido</h3>
          {importSummary ? (
            <ul>
              <li>
                ✓ {importSummary.lines} linha{importSummary.lines === 1 ? '' : 's'} de dados
              </li>
              {importSummary.sheets.length > 0 && (
                <li>
                  ✓ {importSummary.sheets.length} aba{importSummary.sheets.length === 1 ? '' : 's'}:{' '}
                  {importSummary.sheets.slice(0, 4).join(', ')}
                  {importSummary.sheets.length > 4 ? '…' : ''}
                </li>
              )}
              <li>✓ Colunas: {importSummary.columns.slice(0, 6).join(', ')}</li>
              {importKind === 'fuelings' &&
                !importSummary.columns.some((c) =>
                  /^(km|km atual|hodometro|odometro)$/i.test(c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')),
                ) && <li className="warn">! Sem coluna de km: a leitura ficará em branco até ser informada</li>}
            </ul>
          ) : (
            <p>Escolha um arquivo para ver aqui as abas, colunas e linhas encontradas antes de importar.</p>
          )}
        </aside>
      </div>
      {importResult && (
        <>
          <p>
            {importResult.imported != null
              ? importResult.imported + ' registro(s) importado(s)'
              : importResult.rows.filter((x) => x.status === 'ready').length + ' linha(s) apta(s)'}
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Linha</th>
                  <th>Aba</th>
                  <th>Código</th>
                  <th>Placa</th>
                  <th>Situação</th>
                  <th>Valor</th>
                  <th>Motivo</th>
                </tr>
              </thead>
              <tbody>
                {importResult.rows.map((r) => (
                  <tr key={r.line}>
                    <td>{r.line}</td>
                    <td>{r.sheet}</td>
                    <td>{r.id ?? r.assetId}</td>
                    <td>{r.plate}</td>
                    <td>
                      {
                        {
                          ready: 'Apta',
                          duplicate: 'Duplicada',
                          invalid: 'Inválida',
                          imported: 'Importada',
                          error: 'Erro',
                        }[r.status]
                      }
                    </td>
                    <td>
                      {r.payload?.totalMinor != null
                        ? brl(r.payload.totalMinor)
                        : r.payload?.amountMinor != null
                          ? brl(r.payload.amountMinor)
                          : r.payload?.totalCostMinor != null
                            ? brl(r.payload.totalCostMinor)
                            : '—'}
                    </td>
                    <td>{r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
