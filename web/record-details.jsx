import React from 'react';
import { ACTION_LABELS, isDestructive } from './action-model.mjs';
import { brl, formatValue, recordId, shortDate, unwrap } from './record-format.js';

/** Correção auditada da leitura de um abastecimento. */
export function FuelCorrection({ screen, selected, setBusy, backend, auth, setChosen, setRefresh, setError, busy }) {
  return (
    <form
      key={selected.id}
      className="content-panel"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        setBusy(true);
        try {
          await backend.action({
            auth,
            screenId: screen,
            action: 'correct',
            input: {
              id: selected.id,
              expectedVersion: selected.version,
              odometer: Number(form.get('km')),
              reason: form.get('reason'),
            },
          });
          setChosen(null);
          setRefresh((n) => n + 1);
        } catch (e) {
          setError(e.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Quilometragem corrigida
        <input required type="number" min="0" step="any" name="km" defaultValue={unwrap(selected).odometer} />
      </label>
      <label>
        Justificativa
        <input required name="reason" maxLength="300" />
      </label>
      <button disabled={busy}>Corrigir leitura</button>
    </form>
  );
}
/** Registro selecionado e ações permitidas na etapa atual. */
export function SelectedRecord({ screen, selected, actions, openAction }) {
  return (
    <div className="record-detail">
      <div>
        <p className="eyebrow">REGISTRO SELECIONADO</p>
        <h3>{unwrap(selected)?.title ?? unwrap(selected)?.name ?? unwrap(selected)?.plate ?? recordId(selected)}</h3>
        <p>
          Identificador: {recordId(selected)}
          {selected.version != null ? ' · Revisão ' + selected.version : ''}
        </p>
      </div>
      <div className="detail-actions">
        {actions
          .filter((a) => !(a === 'create') && !(a === 'save' && screen === 'fleet'))
          .map((a) => (
            <button
              key={a}
              type="button"
              className={isDestructive(screen, a) ? 'danger-action' : 'secondary'}
              onClick={() => openAction(a)}
            >
              {screen === 'tires' && a === 'remove' ? 'Retirar pneu' : (ACTION_LABELS[a] ?? a)}
            </button>
          ))}
        {screen === 'fleet' && actions.includes('save') && (
          <button className="secondary" onClick={() => openAction('save')}>
            Editar veículo
          </button>
        )}
      </div>
    </div>
  );
}
export function FreightDetail({ selected }) {
  return (
    <section className="freight-detail" aria-label="Detalhamento do frete">
      <h3>Resumo da viagem</h3>
      <div className="freight-detail-grid">
        <div>
          <small>Cliente</small>
          <strong>{unwrap(selected).customerPartyId}</strong>
        </div>
        <div>
          <small>Carga</small>
          <strong>{unwrap(selected).cargoDescription}</strong>
        </div>
        <div>
          <small>Veículo</small>
          <strong>{unwrap(selected).vehicleAssetId || 'Aguardando despacho'}</strong>
        </div>
        <div>
          <small>Motorista</small>
          <strong>{unwrap(selected).driverPartyId || 'Aguardando despacho'}</strong>
        </div>
        <div>
          <small>Saída / chegada</small>
          <strong>
            {unwrap(selected).odometerStart ?? '—'} / {unwrap(selected).odometerEnd ?? '—'} km
          </strong>
        </div>
        <div>
          <small>Distância percorrida</small>
          <strong>{unwrap(selected).distanceKm ?? '—'} km</strong>
        </div>
        <div>
          <small>Receita prevista</small>
          <strong>{brl(unwrap(selected).priceMinor)}</strong>
        </div>
        <div>
          <small>Despesas</small>
          <strong>{brl(unwrap(selected).expenseMinor)}</strong>
        </div>
        <div>
          <small>Resultado estimado</small>
          <strong>{brl(unwrap(selected).marginMinor)}</strong>
        </div>
      </div>
      <div className="freight-detail-history">
        <div>
          <h4>Andamento</h4>
          {(unwrap(selected).statusEvents ?? []).length ? (
            <ol>
              {unwrap(selected).statusEvents.map((x, i) => (
                <li key={i}>
                  <strong>{formatValue(x.status, 'status')}</strong> · {new Date(x.occurredAt).toLocaleString('pt-BR')}{' '}
                  {x.location ? ' · ' + x.location : ''} {x.notes ? ' — ' + x.notes : ''}
                </li>
              ))}
            </ol>
          ) : (
            <p>Nenhum evento informado.</p>
          )}
        </div>
        <div>
          <h4>Ocorrências</h4>
          {(unwrap(selected).incidents ?? []).length ? (
            <ol>
              {unwrap(selected).incidents.map((x) => (
                <li key={x.id}>
                  <strong>{x.type}</strong> · {x.description} · Custo estimado {brl(x.costMinor)}
                </li>
              ))}
            </ol>
          ) : (
            <p>Nenhuma ocorrência registrada.</p>
          )}
        </div>
        <div>
          <h4>Despesas lançadas</h4>
          {(unwrap(selected).expenses ?? []).length ? (
            <ol>
              {unwrap(selected).expenses.map((x) => (
                <li key={x.id}>
                  {x.description} — {brl(x.amountMinor)} ({x.category})
                </li>
              ))}
            </ol>
          ) : (
            <p>Nenhuma despesa lançada.</p>
          )}
        </div>
      </div>
    </section>
  );
}
export function EquipmentInspections({ selected }) {
  return (
    <section className="freight-detail">
      <h3>Histórico de inspeções</h3>
      {(unwrap(selected).inspections ?? []).length ? (
        <ol>
          {unwrap(selected).inspections.map((i) => (
            <li key={i.id}>
              {shortDate(i.performedAt)} · {formatValue(i.result, 'inspectionStatus')} · {i.inspector} — {i.notes}
            </li>
          ))}
        </ol>
      ) : (
        <p>Nenhuma inspeção registrada.</p>
      )}
    </section>
  );
}
export function EquipmentHistory({ selected }) {
  return (
    <section className="freight-detail">
      <h3>Histórico de manutenção</h3>
      {(unwrap(selected).history ?? []).length ? (
        <ol>
          {unwrap(selected).history.map((i) => (
            <li key={i.id}>
              {shortDate(i.occurredAt)} · {i.hourmeter} h · {i.notes} · {brl(i.costMinor)}
            </li>
          ))}
        </ol>
      ) : (
        <p>Nenhum serviço registrado.</p>
      )}
    </section>
  );
}
