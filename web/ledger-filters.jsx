import React from 'react';
import { brl } from './record-format.js';

/** Filtro por competência e totais calculados no servidor. */
export function LedgerFilters({ screen, financialScope, setChosen, setPage, setFinancialScope, vehicles, data }) {
  return (
    <section className="content-panel p6-filters">
      <h2>Filtrar por competência</h2>
      <div className="field-grid">
        <label>
          Veículo
          <select
            value={financialScope.assetId}
            onChange={(e) => {
              setChosen(null);
              setPage(1);
              setFinancialScope((v) => ({ ...v, assetId: e.target.value }));
            }}
          >
            <option value="">Todos os veículos</option>
            {vehicles.map((v) => (
              <option key={v.assetId} value={v.assetId}>
                {v.plate} · {v.assetId}
              </option>
            ))}
          </select>
        </label>
        {[
          ['from', 'De'],
          ['to', 'Até'],
        ].map(([k, l]) => (
          <label key={k}>
            {l}
            <input
              type="date"
              value={financialScope[k]}
              onChange={(e) => {
                setChosen(null);
                setPage(1);
                setFinancialScope((v) => ({ ...v, [k]: e.target.value }));
              }}
            />
          </label>
        ))}
      </div>
      <button
        className="secondary"
        onClick={() => {
          setPage(1);
          setChosen(null);
          setFinancialScope({ assetId: '', from: '', to: '' });
        }}
      >
        Limpar filtros
      </button>
      <p>Registros antigos sem data de competência são exibidos somente sem filtro de data.</p>
      <div className="p6-totals">
        <strong
          className="semantic-value"
          data-tone={screen === 'finance' ? 'good' : screen === 'payables' ? 'warn' : 'info'}
        >
          {screen === 'finance'
            ? 'Receitas: + ' + brl(data.totals?.incomeMinor)
            : (screen === 'payables' ? 'A pagar: ' : 'A receber: ') + brl(data.totals?.balanceMinor)}
        </strong>
        {screen === 'finance' && (
          <strong className="semantic-value" data-tone="danger">
            Despesas: − {brl(data.totals?.expenseMinor)}
          </strong>
        )}
      </div>
    </section>
  );
}
