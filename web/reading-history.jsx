import React, { useEffect, useState } from 'react';
const labels = {
  manual: 'Leitura manual / cadastro',
  fuel: 'Abastecimento',
  'freight-start': 'Saída do frete',
  'freight-end': 'Chegada do frete',
  maintenance: 'OS preventiva',
};
export function ReadingHistory({ backend, auth, rows, canCorrect, reload, revision }) {
  const [assetId, setAsset] = useState(''),
    [data, setData] = useState(null),
    [edit, setEdit] = useState(null),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setData(null);
    setEdit(null);
    if (assetId)
      backend
        .load({ screenId: 'readings', auth, context: { assetId } })
        .then((x) => {
          if (live) setData(x);
        })
        .catch((e) => {
          if (live) setNotice(e.message);
        });
    return () => {
      live = false;
    };
  }, [assetId, auth, backend, revision]);
  const vehicle = rows.find((r) => r.id === assetId);
  async function apply(action, input) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await backend.action({ screenId: 'readings', auth, action, input });
      setEdit(null);
      setNotice('Leitura registrada.');
      reload();
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="content-panel">
      <h2>Histórico de leituras</h2>
      <label>
        Veículo{' '}
        <select
          value={assetId}
          onChange={(e) => {
            setAsset(e.target.value);
            setNotice('');
          }}
        >
          <option value="">Selecione um veículo</option>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.payload.plate} · {r.id}
            </option>
          ))}
        </select>
      </label>
      {data?.suggestion && (
        <p>
          Hodômetro informado pelo GPS: <strong>{data.suggestion.value.toLocaleString('pt-BR')} km</strong> ·{' '}
          {new Date(data.suggestion.at).toLocaleString('pt-BR')}. Confira no veículo.{' '}
          <button
            type="button"
            className="secondary"
            disabled={busy || data.suggestion.value < Number(vehicle?.payload.odometer ?? 0)}
            onClick={() => {
              if (window.confirm('Confirmar esta leitura do GPS?'))
                apply('save', {
                  assetId,
                  odometer: data.suggestion.value,
                  confirmMeasurement: true,
                  confirmJump: true,
                  expectedVersion: vehicle.version,
                });
            }}
          >
            Confirmar leitura
          </button>
        </p>
      )}
      {canCorrect && vehicle && (
        <button
          className="secondary"
          type="button"
          onClick={() =>
            setEdit({
              source: 'manual',
              id: assetId,
              version: vehicle.version,
              metric: 'odometer',
              value: vehicle.payload.odometer,
            })
          }
        >
          Corrigir leitura manual
        </button>
      )}
      {data?.timeline?.map((r, i) => (
        <div className="p4-alert-row" key={r.source + r.id + r.version + r.metric + i}>
          <div>
            <strong>
              {r.value.toLocaleString('pt-BR')} {r.metric === 'hourmeter' ? 'h' : 'km'} · {labels[r.source]}
            </strong>
            <small>
              {r.at ? new Date(r.at).toLocaleString('pt-BR') : ''} · {r.id}{' '}
              {r.actor?.username ? ' · ' + r.actor.username : ''}{' '}
              {r.correction ? ' · Ajustado: ' + r.correction.reason : ''}
            </small>
          </div>
          {canCorrect && r.source !== 'manual' && (
            <button type="button" className="secondary" onClick={() => setEdit(r)}>
              Corrigir
            </button>
          )}
        </div>
      ))}
      {edit && (
        <form
          className="field-grid"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            if (window.confirm('Registrar correção com autoria e justificativa?'))
              apply('correct', {
                assetId,
                source: edit.source,
                id: edit.id,
                expectedVersion: edit.version,
                metric: f.get('metric') ?? edit.metric,
                value: Number(f.get('value')),
                reason: String(f.get('reason')),
              });
          }}
        >
          <label>
            Métrica
            <select
              name="metric"
              value={edit.metric}
              onChange={(e) =>
                setEdit({
                  ...edit,
                  metric: e.target.value,
                  value: e.target.value === 'hourmeter' ? vehicle.payload.hourmeter : vehicle.payload.odometer,
                })
              }
              disabled={edit.source !== 'manual'}
            >
              <option value="odometer">Quilometragem</option>
              <option value="hourmeter">Horímetro</option>
            </select>
          </label>
          <label>
            Valor corrigido
            <input
              key={edit.source + edit.id + edit.metric}
              name="value"
              type="number"
              min="0"
              step="any"
              defaultValue={edit.value}
              required
            />
          </label>
          <label>
            Justificativa
            <input name="reason" required maxLength="500" />
          </label>
          <button className="primary" disabled={busy}>
            Salvar correção
          </button>
          <button type="button" className="secondary" onClick={() => setEdit(null)}>
            Cancelar
          </button>
        </form>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
