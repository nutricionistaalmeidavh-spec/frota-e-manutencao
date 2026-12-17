import React, { useEffect, useState } from 'react';
import { cellTone, isStateKey, moneySign } from './ui-semantics.mjs';
import { AnimatedMoney } from './ui-polish.jsx';
import './v2-workspaces.css';
const brl = (v) =>
  v == null ? '—' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v / 100);
const num = (v) => (v == null ? '—' : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(v));
const day = (d) => d.toISOString().slice(0, 10);
export function AnalyticsWorkspace({ backend, auth, initial }) {
  const [from, setFrom] = useState(() => day(new Date(Date.now() - 29 * 86400000))),
    [to, setTo] = useState(() => day(new Date())),
    [data, setData] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [cost, setCost] = useState(''),
    [margin, setMargin] = useState('20'),
    [units, setUnits] = useState('1'),
    [quote, setQuote] = useState(null);
  const call = (action, input) => backend.action({ screenId: 'analytics', action, input, auth });
  async function query() {
    setBusy(true);
    setError('');
    try {
      setData(await call('query', { from, to }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void query();
  }, [backend, auth]);
  async function price(e) {
    e.preventDefault();
    setError('');
    setQuote(null);
    try {
      setQuote(
        await call('quote', {
          costMinor: Math.round(Number(cost) * 100),
          marginPercent: Number(margin),
          units: Number(units),
        }),
      );
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <section className="content-panel v2-workspace">
      <header>
        <h2>Indicadores e precificação</h2>
        <p>
          Resultados por competência e quilômetros efetivamente observados. Não utiliza o hodômetro acumulado como
          distância do período.
        </p>
      </header>
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      <form
        className="v2-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          void query();
        }}
      >
        <label>
          De
          <input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          Até
          <input type="date" required value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button className="primary" disabled={busy}>
          Consultar período
        </button>
      </form>
      {data && (
        <>
          <div className="v2-grid">
            {[
              ['Receita', data.totals.revenueMinor, 'revenueMinor'],
              ['Despesas', data.totals.expenseMinor, 'expenseMinor'],
              ['Resultado', data.totals.revenueMinor - data.totals.expenseMinor, 'marginMinor'],
            ].map(([label, v, k]) => (
              <div className="v2-stat semantic-card" data-tone={cellTone(k, v)} key={label}>
                <span>{label}</span>
                <strong>
                  <AnimatedMoney value={v} sign={moneySign(k, v)} />
                </strong>
              </div>
            ))}
          </div>
          {data.undatedCount > 0 && <p>{data.undatedCount} lançamento(s) sem data confiável não entram no recorte.</p>}
          <h3>Resultado por veículo</h3>
          <p>
            Distância entre a primeira e a última medição no período. Sem duas medições consistentes, o custo por km
            fica indisponível; cobertura parcial não equivale ao período integral.
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {['Veículo', 'Receita', 'Despesas', 'Resultado', 'KM observados', 'R$/km', 'Medições'].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.vehicles.map((v) => (
                  <tr key={v.assetId}>
                    <td>{v.assetId}</td>
                    <td className="semantic-value" data-tone={cellTone('revenueMinor', v.revenueMinor)}>
                      {moneySign('revenueMinor', v.revenueMinor)}
                      {moneySign('revenueMinor', v.revenueMinor) ? ' ' : ''}
                      {brl(v.revenueMinor)}
                    </td>
                    <td className="semantic-value" data-tone={cellTone('expenseMinor', v.expenseMinor)}>
                      {moneySign('expenseMinor', v.expenseMinor)}
                      {moneySign('expenseMinor', v.expenseMinor) ? ' ' : ''}
                      {brl(v.expenseMinor)}
                    </td>
                    <td className="semantic-value" data-tone={cellTone('marginMinor', v.marginMinor)}>
                      {moneySign('marginMinor', v.marginMinor)}
                      {moneySign('marginMinor', v.marginMinor) ? ' ' : ''}
                      {brl(v.marginMinor)}
                    </td>
                    <td>{num(v.distanceKm)}</td>
                    <td>{brl(v.costPerKmMinor)}</td>
                    <td>{v.measurementCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Resultado por equipamento</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {['Equipamento', 'Veículo', 'Receita', 'Despesas diretas', 'Resultado direto'].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.equipment.map((v) => (
                  <tr key={v.equipmentId}>
                    <td>{v.name}</td>
                    <td>{v.assetId}</td>
                    <td className="semantic-value" data-tone={cellTone('revenueMinor', v.revenueMinor)}>
                      {moneySign('revenueMinor', v.revenueMinor)}
                      {moneySign('revenueMinor', v.revenueMinor) ? ' ' : ''}
                      {brl(v.revenueMinor)}
                    </td>
                    <td className="semantic-value" data-tone={cellTone('expenseMinor', v.expenseMinor)}>
                      {moneySign('expenseMinor', v.expenseMinor)}
                      {moneySign('expenseMinor', v.expenseMinor) ? ' ' : ''}
                      {brl(v.expenseMinor)}
                    </td>
                    <td className="semantic-value" data-tone={cellTone('marginMinor', v.marginMinor)}>
                      {moneySign('marginMinor', v.marginMinor)}
                      {moneySign('marginMinor', v.marginMinor) ? ' ' : ''}
                      {brl(v.marginMinor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Ocupação observada</h3>
          <p>Horas do calendário, não horas contratuais. Tempo sem alocação registrada não prova ociosidade real.</p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    'Veículo',
                    'Serviços (h)',
                    'Fretes (h)',
                    'Manutenção (h)',
                    'Ocupado (h)',
                    'Sem alocação (h)',
                    'Ocupação',
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.utilization.map((v) => (
                  <tr key={v.assetId}>
                    <td>{v.assetId}</td>
                    <td>{num(v.serviceHours)}</td>
                    <td>{num(v.freightHours)}</td>
                    <td>{num(v.maintenanceHours)}</td>
                    <td>{num(v.occupiedHours)}</td>
                    <td>{num(v.unallocatedHours)}</td>
                    <td>{v.utilizationPercent == null ? '—' : v.utilizationPercent + '%'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <form className="v2-form" onSubmit={price}>
        <h3>Calculadora de preço mínimo</h3>
        <p>
          Inclua mão de obra, combustível, deslocamento, manutenção, despesas indiretas e tributos no custo estimado.
          Margem sobre o preço de venda, não markup.
        </p>
        <div className="v2-grid">
          <label>
            Custo estimado (R$)
            <input
              type="number"
              min="0"
              step="0.01"
              required
              value={cost}
              onChange={(e) => {
                setCost(e.target.value);
                setQuote(null);
              }}
            />
          </label>
          <label>
            Margem desejada (%)
            <input
              type="number"
              min="0"
              max="99.99"
              step="0.01"
              required
              value={margin}
              onChange={(e) => {
                setMargin(e.target.value);
                setQuote(null);
              }}
            />
          </label>
          <label>
            Unidades faturáveis
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={units}
              onChange={(e) => {
                setUnits(e.target.value);
                setQuote(null);
              }}
            />
          </label>
        </div>
        <button className="primary">Calcular preço mínimo</button>
        {quote && (
          <div className="v2-grid">
            <div className="v2-stat">
              <span>Preço total mínimo</span>
              <strong>{brl(quote.minimumTotalMinor)}</strong>
            </div>
            <div className="v2-stat">
              <span>Tarifa mínima por unidade</span>
              <strong>{brl(quote.minimumRateMinor)}</strong>
            </div>
          </div>
        )}
      </form>
    </section>
  );
}
