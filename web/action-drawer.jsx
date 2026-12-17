import React from 'react';
import { isDestructive } from './action-model.mjs';
import { Icon } from './icons.jsx';
import { actionSubmitLabel, actionTitle, recordId } from './record-format.js';
import { HelpTip } from './ux.jsx';

/** Formulário da ação escolhida. */
export function ActionDrawer({
  screen,
  actionFields,
  draft,
  panel,
  closePanel,
  title,
  selected,
  busy,
  submitAction,
  setDraft,
  error,
}) {
  const billing = actionFields.some((x) => x.key === 'billingMode') && actionFields.some((x) => x.key === 'rateMinor');
  const estimate = billing
    ? Number(String(draft.rateMinor ?? '').replace(',', '.')) *
      (draft.billingMode === 'fixed' ? 1 : Number(String(draft.estimatedUnits ?? '').replace(',', '.')))
    : NaN;
  return (
    <div
      className={'overlay ' + (isDestructive(screen, panel) ? 'critical-overlay' : 'drawer-overlay')}
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closePanel();
      }}
    >
      <section className="form-panel" role="dialog" aria-modal="true" aria-labelledby="form-heading">
        <div className="form-head">
          <div>
            <span className="eyebrow">{title.toLocaleUpperCase('pt-BR')}</span>
            <h2 id="form-heading">{actionTitle(screen, panel, selected)}</h2>
            <p>{selected ? 'Registro: ' + recordId(selected) : 'Preencha os campos e confirme a ação.'}</p>
          </div>
          <button className="close" aria-label="Fechar formulário" type="button" disabled={busy} onClick={closePanel}>
            <Icon name="close" size={19} />
          </button>
        </div>
        <form onSubmit={submitAction}>
          <div className="field-grid">
            {actionFields.length ? (
              actionFields
                .filter((field) => !field.showIf || field.showIf(draft))
                .map((field) => (
                  <label key={field.key} className={field.type === 'textarea' ? 'wide-field' : ''}>
                    <span>
                      {field.label}
                      {field.required ? ' *' : ''}
                      {field.help && <HelpTip text={field.help} />}
                    </span>
                    {field.type === 'textarea' ? (
                      <textarea
                        rows={4}
                        value={draft[field.key] ?? ''}
                        onChange={(e) => setDraft((d) => ({ ...d, [field.key]: e.target.value }))}
                      />
                    ) : field.type === 'select' ? (
                      <select
                        data-testid={'field-' + field.key.replaceAll('.', '-')}
                        value={draft[field.key] ?? ''}
                        required={field.required}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            [field.key]: e.target.value,
                            ...(field.key === 'trigger.metric' ? { 'trigger.baseline': '' } : {}),
                            ...(field.key === 'billingMode' && e.target.value === 'fixed'
                              ? { estimatedUnits: '1' }
                              : {}),
                          }))
                        }
                      >
                        {!field.options?.length && <option value="">Nenhuma opção disponível</option>}
                        {(field.options ?? []).map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        data-testid={'field-' + field.key.replaceAll('.', '-')}
                        type={
                          field.type === 'baseline'
                            ? draft['trigger.metric'] === 'calendar-days'
                              ? 'date'
                              : 'number'
                            : field.type === 'money' || field.type === 'number'
                              ? 'number'
                              : field.type === 'date'
                                ? 'date'
                                : field.type === 'datetime-local'
                                  ? 'datetime-local'
                                  : 'text'
                        }
                        step={
                          field.type === 'money'
                            ? '0.01'
                            : field.type === 'number' || field.type === 'baseline'
                              ? 'any'
                              : undefined
                        }
                        min={field.min}
                        required={field.required}
                        readOnly={field.readOnly}
                        placeholder={field.placeholder}
                        value={draft[field.key] ?? ''}
                        onChange={(e) => setDraft((d) => ({ ...d, [field.key]: e.target.value }))}
                      />
                    )}
                  </label>
                ))
            ) : (
              <p className="wide-field">Esta operação não exige informações adicionais.</p>
            )}
          </div>
          {billing && (
            <div className="live-total" aria-live="polite">
              <span>Orçamento</span>
              <strong>
                {Number.isFinite(estimate) && estimate > 0
                  ? estimate.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
                  : '—'}
              </strong>
              <small>
                {draft.billingMode === 'fixed'
                  ? 'Valor fechado'
                  : Number.isFinite(estimate) && estimate > 0
                    ? draft.estimatedUnits +
                      ' × ' +
                      Number(String(draft.rateMinor).replace(',', '.')).toLocaleString('pt-BR', {
                        style: 'currency',
                        currency: 'BRL',
                      })
                    : 'Informe valor e quantidade'}
              </small>
            </div>
          )}
          {isDestructive(screen, panel) && (
            <p className="destructive-note">
              A operação pode alterar dados existentes. Haverá uma confirmação antes de executar.
            </p>
          )}
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <button className="secondary" type="button" disabled={busy} onClick={closePanel}>
              Voltar
            </button>
            <button
              className={isDestructive(screen, panel) ? 'danger-button' : 'primary'}
              type="submit"
              disabled={busy || actionFields.some((f) => f.required && f.type === 'select' && !f.options?.length)}
            >
              {busy ? 'Salvando…' : actionSubmitLabel(screen, panel, selected)}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
