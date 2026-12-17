import React, { useEffect, useState } from 'react';
import './reports-workspace.css';
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const fields = [
  ['acquiredOn', 'Data de aquisição', 'date'],
  ['acquisitionMinor', 'Valor de aquisição (R$)', 'money'],
  ['residualMinor', 'Valor residual (R$)', 'money'],
  ['usefulLifeMonths', 'Vida útil em meses', 'number'],
  ['capitalRatePercent', 'Custo de capital anual (%)', 'number'],
  ['financingPrincipalMinor', 'Valor financiado (R$)', 'money'],
  ['financingRatePercent', 'Taxa anual do financiamento (%)', 'number'],
  ['financingMonths', 'Prazo do financiamento (meses)', 'number'],
];
const metrics = [
  ['revenueMinor', 'Receita'],
  ['expenseMinor', 'Despesas registradas'],
  ['marginMinor', 'Resultado registrado'],
  ['operatingCostMinor', 'Custo operacional'],
  ['economicTcoMinor', 'TCO econômico estimado'],
  ['economicMarginMinor', 'Resultado econômico'],
  ['depreciationMinor', 'Depreciação'],
  ['bookValueMinor', 'Valor contábil'],
  ['capitalCostMinor', 'Custo do capital'],
  ['kmPerLiter', 'Consumo (km/l)'],
  ['distanceKm', 'Distância observada (km)'],
  ['costPerKmMinor', 'Custo/km'],
  ['workedHours', 'Horas trabalhadas'],
  ['costPerHourMinor', 'Custo/h'],
  ['productiveHours', 'Horas produtivas'],
  ['maintenanceHours', 'Horas manutenção'],
  ['utilizationPercent', 'Utilização (%)'],
  ['remainingLifeMonths', 'Vida útil restante (meses)'],
];
const fmt = (k, v) =>
  v == null
    ? 'Não informado'
    : typeof v === 'number'
      ? new Intl.NumberFormat(
          'pt-BR',
          k.endsWith('Minor') ? { style: 'currency', currency: 'BRL' } : { maximumFractionDigits: 2 },
        ).format(k.endsWith('Minor') ? v / 100 : v)
      : String(v);
function download(r) {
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
async function picture(file) {
  if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024)
    throw Error('Escolha uma imagem JPEG, PNG ou WebP de até 20 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const c = document.createElement('canvas'),
      scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    c.width = Math.max(1, Math.round(bitmap.width * scale));
    c.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = c.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, c.width, c.height);
    context.drawImage(bitmap, 0, 0, c.width, c.height);
    const data = c.toDataURL('image/jpeg', 0.78);
    if (data.length > 1400000) throw Error('Imagem muito grande após compressão.');
    return data;
  } finally {
    bitmap.close();
  }
}
export function DossierAssetPart({ d, canEdit, save, busy, part, ranking = [], averages }) {
  const [edit, setEdit] = useState(false),
    [form, setForm] = useState({});
  const p = d.profile,
    primary = p.photos?.find((x) => x.id === p.primaryPhotoId);
  useEffect(() => {
    setForm({
      category: d.category,
      unit: d.unit,
      ...Object.fromEntries(
        fields.map(([k, l, t]) => [
          k,
          p.patrimony?.[k] == null ? '' : t === 'money' ? p.patrimony[k] / 100 : p.patrimony[k],
        ]),
      ),
    });
  }, [d.version, d.vehicle.assetId]);
  const change = (k, v) => setForm((x) => ({ ...x, [k]: v }));
  const saveForm = () =>
    save(
      d,
      {
        category: form.category,
        unit: form.unit,
        patrimony: Object.fromEntries(
          fields.map(([k, l, t]) => [
            k,
            form[k] === ''
              ? null
              : t === 'date'
                ? form[k]
                : t === 'money'
                  ? Math.round(Number(form[k]) * 100)
                  : Number(form[k]),
          ]),
        ),
      },
      () => setEdit(false),
    );
  if (part === 'header')
    return (
      <div className="dossier-workspace">
        <div className="dossier-head">
          {primary ? (
            <img className="dossier-photo" src={primary.data} alt={'Foto de ' + d.vehicle.plate} />
          ) : (
            <div className="dossier-photo dossier-placeholder">Sem foto cadastrada</div>
          )}
          <div>
            <p className="eyebrow">IDENTIFICAÇÃO E INDICADORES</p>
            <strong>{d.vehicle.plate}</strong>
            <p>
              {[d.vehicle.manufacturer ?? d.vehicle.brand, d.vehicle.model, d.vehicle.year, d.category, d.unit]
                .filter(Boolean)
                .join(' · ') || d.vehicle.assetId}
            </p>
            <p>
              {d.vehicle.archivedAt ? 'Arquivado' : 'Cadastro ativo'} · {fmt('odometer', d.vehicle.odometer)} km
            </p>
            <p>
              Completude: <strong>{d.completeness}%</strong>
            </p>
            <progress value={d.completeness} max="100" />
          </div>
        </div>
        <div className="reporting-kpis">
          {metrics
            .filter(([k]) =>
              [
                'revenueMinor',
                'expenseMinor',
                'marginMinor',
                'economicTcoMinor',
                'kmPerLiter',
                'costPerKmMinor',
              ].includes(k),
            )
            .map(([k, l]) => (
              <div key={k}>
                <span>{l}</span>
                <strong
                  className={
                    k === 'expenseMinor'
                      ? 'reporting-negative'
                      : k === 'revenueMinor'
                        ? 'reporting-positive'
                        : k === 'marginMinor'
                          ? d.metrics[k] < 0
                            ? 'reporting-negative'
                            : 'reporting-positive'
                          : ''
                  }
                >
                  {fmt(k, d.metrics[k])}
                </strong>
              </div>
            ))}
        </div>
        <details className="reporting-details">
          <summary>Fotos do veículo ({p.photos?.length ?? 0})</summary>
          {canEdit && (
            <div className="reporting-actions">
              <label>
                Adicionar foto real
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy || (p.photos?.length ?? 0) >= 6}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) await save(d, async () => ({ addPhoto: await picture(file) }));
                  }}
                />
              </label>
            </div>
          )}
          {!!p.photos?.length && (
            <div className="dossier-gallery">
              {p.photos.map((x) => (
                <div key={x.id}>
                  <img src={x.data} alt="Foto do veículo" />
                  {canEdit && (
                    <div className="reporting-actions">
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy || x.id === p.primaryPhotoId}
                        onClick={() => save(d, { primaryPhotoId: x.id })}
                      >
                        Principal
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm('Remover esta foto?')) save(d, { removePhotoId: x.id });
                        }}
                      >
                        Remover
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          {!p.photos?.length && !canEdit && <p>Nenhuma foto cadastrada.</p>}
        </details>
      </div>
    );
  if (part === 'summary')
    return (
      <div className="dossier-workspace">
        <div className="reporting-kpis">
          {metrics
            .filter(
              ([k]) =>
                ![
                  'revenueMinor',
                  'expenseMinor',
                  'marginMinor',
                  'economicTcoMinor',
                  'kmPerLiter',
                  'costPerKmMinor',
                ].includes(k),
            )
            .map(([k, l]) => (
              <div key={k}>
                <span>{l}</span>
                <strong
                  className={
                    k.includes('Margin') || k === 'marginMinor'
                      ? d.metrics[k] < 0
                        ? 'reporting-negative'
                        : 'reporting-positive'
                      : ''
                  }
                >
                  {fmt(k, d.metrics[k])}
                </strong>
                {['kmPerLiter', 'costPerKmMinor', 'costPerHourMinor', 'utilizationPercent'].includes(k) && (
                  <small>Comparáveis: {fmt(k, d.benchmark[k])}</small>
                )}
              </div>
            ))}
        </div>
        <p className="reporting-note">
          TCO estimado não é saída de caixa. A ausência de dados não é considerada zero. Sem alocação observada não
          comprova disponibilidade.
        </p>
        <details className="reporting-details" open>
          <summary>
            Lacunas ({d.gaps.length}) e alertas ({d.alerts.length})
          </summary>
          {[...d.gaps.map((x) => 'Falta: ' + x), ...d.alerts].map((x, i) => (
            <p key={i}>{x}</p>
          ))}
          {!d.gaps.length && !d.alerts.length && <p>Nenhuma pendência identificada.</p>}
        </details>
      </div>
    );
  if (part === 'patrimony')
    return (
      <div className="dossier-workspace">
        {canEdit && (
          <button type="button" className="secondary" disabled={busy} onClick={() => setEdit((x) => !x)}>
            Editar patrimônio e categoria
          </button>
        )}
        {edit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveForm();
            }}
          >
            <fieldset className="reporting-filters" disabled={busy}>
              <label>
                Categoria
                <input
                  value={form.category ?? ''}
                  onChange={(e) => change('category', e.target.value)}
                  maxLength={120}
                />
              </label>
              <label>
                Unidade
                <input value={form.unit ?? ''} onChange={(e) => change('unit', e.target.value)} maxLength={120} />
              </label>
              {fields.map(([k, l, t]) => (
                <label key={k}>
                  {l}
                  <input
                    value={form[k] ?? ''}
                    type={t === 'date' ? 'date' : 'number'}
                    min={t === 'date' ? undefined : 0}
                    step={t === 'money' || k.endsWith('Percent') ? '.01' : '1'}
                    onChange={(e) => change(k, e.target.value)}
                  />
                </label>
              ))}
            </fieldset>
            <p>Depreciação linear; custo de capital sobre valor contábil. Campo vazio significa não informado.</p>
            <button type="submit" className="primary" disabled={busy}>
              Salvar patrimônio
            </button>
          </form>
        )}
        <details className="reporting-details" open>
          <summary>Patrimônio e financiamento</summary>
          {fields.map(([k, l]) => (
            <p key={k}>
              {l}: {fmt(k, p.patrimony?.[k])}
            </p>
          ))}
        </details>
        <div className="reporting-kpis">
          {metrics
            .filter(([k]) =>
              [
                'economicTcoMinor',
                'economicMarginMinor',
                'depreciationMinor',
                'bookValueMinor',
                'capitalCostMinor',
                'remainingLifeMonths',
              ].includes(k),
            )
            .map(([k, l]) => (
              <div key={k}>
                <span>{l}</span>
                <strong>{fmt(k, d.metrics[k])}</strong>
              </div>
            ))}
        </div>
        <p className="reporting-note">
          TCO estimado não é saída de caixa. A ausência de dados não é considerada zero. Sem alocação observada não
          comprova disponibilidade.
        </p>
      </div>
    );
  if (part === 'benchmark')
    return (
      <div className="dossier-workspace">
        <details className="reporting-details" open>
          <summary>Comparativos · {d.benchmark.sample} outros veículos ativos</summary>
          <p>
            Categoria/unidade quando informadas. Amostras válidas: distância {d.benchmark.distanceSample}, consumo{' '}
            {d.benchmark.fuelSample}, horas {d.benchmark.hourSample}.
          </p>
          {[
            ['kmPerLiter', 'Consumo'],
            ['costPerKmMinor', 'Custo/km'],
            ['costPerHourMinor', 'Custo/h'],
            ['averageMarginMinor', 'Resultado médio'],
          ].map(([k, l]) => (
            <p key={k}>
              {l}: {fmt(k, d.benchmark[k])}
            </p>
          ))}
        </details>
        <div className="reporting-table">
          <table>
            <thead>
              <tr>
                <th>Indicador</th>
                <th>Este veículo</th>
                <th>Média comparável</th>
              </tr>
            </thead>
            <tbody>
              {metrics
                .filter(([k]) => ['kmPerLiter', 'costPerKmMinor', 'costPerHourMinor', 'utilizationPercent'].includes(k))
                .map(([k, l]) => (
                  <tr key={k}>
                    <td>{l}</td>
                    <td>{fmt(k, d.metrics[k])}</td>
                    <td>{fmt(k, d.benchmark[k])}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <details className="reporting-details">
          <summary>Ranking da frota ativa ({ranking.length})</summary>
          {averages && (
            <p>
              Consumo da frota: {fmt('kmPerLiter', averages.kmPerLiter)} · Custo/km:{' '}
              {fmt('costPerKmMinor', averages.costPerKmMinor)}
            </p>
          )}
          <div className="reporting-table">
            <table>
              <thead>
                <tr>
                  <th>Placa</th>
                  <th>Resultado registrado</th>
                  <th>Consumo</th>
                  <th>Custo/km</th>
                </tr>
              </thead>
              <tbody>
                {ranking.map((r) => (
                  <tr key={r.assetId} className={r.assetId === d.vehicle.assetId ? 'selected-row' : ''}>
                    <td>{r.plate}</td>
                    <td>{fmt('marginMinor', r.marginMinor)}</td>
                    <td>{fmt('kmPerLiter', r.kmPerLiter)}</td>
                    <td>{fmt('costPerKmMinor', r.costPerKmMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    );
  return null;
}
const formats = [
  ['pdf', 'executive', 'PDF executivo'],
  ['pdf', 'technical', 'PDF técnico'],
  ['xlsx', 'technical', 'Excel analítico'],
  ['csv', 'technical', 'CSV'],
];
export function DossierExportButtons({ busy, enabled = true, onExport }) {
  return (
    <div className="reporting-actions">
      {formats.map(([format, mode, label]) => (
        <button
          type="button"
          key={label}
          className="secondary"
          disabled={busy || !enabled}
          onClick={() => onExport(format, mode)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
export function DossierPeriod({ from, to, setFrom, setTo, busy }) {
  return (
    <div className="reporting-filters">
      <label>
        De
        <input type="date" required value={from} max={to} disabled={busy} onChange={(e) => setFrom(e.target.value)} />
      </label>
      <label>
        Até
        <input
          type="date"
          required
          value={to}
          min={from}
          max={today()}
          disabled={busy}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
    </div>
  );
}
export function useVehicleDossier({ backend, auth, assetId, enabled, refresh }) {
  const [from, setFrom] = useState(today().slice(0, 7) + '-01'),
    [to, setTo] = useState(today()),
    [state, setState] = useState({ data: null, loading: true, error: '' }),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0),
    [message, setMessage] = useState('');
  const valid = !!from && !!to && from <= to && to <= today();
  const scope = { assetId, from, to },
    key = assetId + '|' + from + '|' + to;
  const call = (action, input) => backend.action({ screenId: 'reports', action, input, auth });
  useEffect(() => {
    if (!enabled || !valid) return;
    let alive = true;
    setState((s) => ({ ...s, data: s.key === key ? s.data : null, loading: true, error: '', key }));
    call('dossier', scope)
      .then((r) => {
        if (alive)
          setState({
            data: r.vehicles?.[0] ?? null,
            ranking: r.ranking ?? [],
            averages: r.averages ?? null,
            loading: false,
            error: '',
            key,
          });
      })
      .catch((e) => {
        if (alive)
          setState({ data: null, loading: false, error: e.message ?? 'Não foi possível consultar a ficha.', key });
      });
    return () => {
      alive = false;
    };
  }, [backend, auth, assetId, from, to, enabled, refresh, revision, valid]);
  async function run(fn) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setMessage(e.message ?? 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  }
  const save = (d, changes, done) =>
    run(async () => {
      const input = typeof changes === 'function' ? await changes() : changes;
      await call('saveDossier', { assetId, expectedVersion: d.version, ...input });
      setRevision((x) => x + 1);
      done?.();
    });
  const emit = (format, mode) =>
    run(async () => {
      download(await call('emitDossier', { ...scope, format, mode }));
      setMessage('Arquivo emitido. O original está na Central de Relatórios.');
    });
  const data = enabled && valid && state.key === key ? state.data : null;
  return {
    data,
    ranking: state.key === key ? (state.ranking ?? []) : [],
    averages: state.key === key ? state.averages : null,
    loading: enabled && valid && (state.loading || state.key !== key),
    error: enabled ? (valid ? (state.key === key ? state.error : '') : 'Informe um período válido até hoje.') : '',
    busy,
    message,
    from,
    to,
    setFrom,
    setTo,
    save,
    emit,
    valid,
    retry: () => setRevision((x) => x + 1),
  };
}
export function DossierWorkspace({ backend, auth, vehicles, onIssued }) {
  const [ids, setIds] = useState([]),
    [from, setFrom] = useState(today().slice(0, 7) + '-01'),
    [to, setTo] = useState(today()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState('');
  const valid = !!from && !!to && from <= to && to <= today() && vehicles.length > 0;
  async function emit(format, mode) {
    if (busy || !valid) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      download(
        await backend.action({
          screenId: 'reports',
          action: 'emitDossier',
          input: { ...(ids.length ? { assetIds: ids } : {}), from, to, format, mode },
          auth,
        }),
      );
      await onIssued?.();
      setSuccess('Arquivo emitido. O original está disponível no histórico abaixo.');
    } catch (e) {
      setError(e.message ?? 'Não foi possível emitir.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="dossier-workspace">
      <h2>Emissão de fichas de veículos</h2>
      <p>
        A ficha completa fica em Frota e Máquinas, no veículo selecionado. Aqui você pode emitir uma ficha individual,
        vários veículos ou toda a frota.
      </p>
      {error && (
        <p role="alert" className="reporting-error">
          {error}
        </p>
      )}
      {success && <p role="status">{success}</p>}
      <label>
        Veículos
        <select
          multiple
          size={Math.min(5, Math.max(2, vehicles.length))}
          value={ids}
          disabled={busy}
          onChange={(e) => setIds([...e.target.selectedOptions].map((x) => x.value))}
        >
          {vehicles.map((v) => (
            <option key={v.assetId} value={v.assetId}>
              {v.plate ?? v.assetId}
              {v.archivedAt ? ' (arquivado)' : ''}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="secondary" disabled={busy} onClick={() => setIds([])}>
        Toda a frota
      </button>
      <p>{ids.length || vehicles.length} veículo(s) para emissão</p>
      <DossierPeriod from={from} to={to} setFrom={setFrom} setTo={setTo} busy={busy} />
      <DossierExportButtons busy={busy} enabled={valid} onExport={emit} />
    </div>
  );
}
