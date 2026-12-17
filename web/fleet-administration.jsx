import React, { useState } from 'react';
const types = { fine: 'Multa', ipva: 'IPVA', insurance: 'Seguro' };
const states = {
  open: 'Em aberto',
  contested: 'Contestada',
  cancelled: 'Cancelada',
  active: 'Ativa',
  returned: 'Devolvida',
};
const brl = (n) => (n / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const date = (s) => s?.slice(0, 10).split('-').reverse().join('/') ?? '—';
const field = (name, label, type = 'text', extra = {}) => (
  <label>
    {label}
    <input name={name} type={type} required {...extra} />
  </label>
);
export function FleetAdministration({ backend, auth, data, permitted, reload }) {
  const [tab, setTab] = useState('obligations'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const can = (action) => Object.hasOwn(permitted, action);
  const submit =
    (action, extra = {}) =>
    async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const input = { ...Object.fromEntries(new FormData(form)), ...extra };
      for (const key of ['amountMinor', 'rateMinor'])
        if (key in input) input[key] = Math.round(Number(input[key]) * 100);
      setBusy(true);
      setError('');
      try {
        await backend.action({ screenId: 'fleet-administration', action, input, auth });
        form.reset();
        reload();
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    };
  const vehicles = new Map((data.vehicles ?? []).map((v) => [v.assetId, v.plate]));
  const customer = new Map((data.customers ?? []).map((c) => [c.$id, c.name]));
  const vehicleSelect = (
    <label>
      Veículo
      <select name="assetId" required>
        <option value="">Selecione</option>
        {[...vehicles].map(([id, plate]) => (
          <option key={id} value={id}>
            {plate}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="content-panel">
      <div className="tracking-actions">
        <button className={tab === 'obligations' ? 'primary' : 'secondary'} onClick={() => setTab('obligations')}>
          Multas, IPVA e seguros
        </button>
        <button className={tab === 'rentals' ? 'primary' : 'secondary'} onClick={() => setTab('rentals')}>
          Contratos de locação
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {tab === 'obligations' ? (
        <>
          {can('obligation') && (
            <details>
              <summary>Nova obrigação</summary>
              <form className="field-grid" onSubmit={submit('obligation', { id: crypto.randomUUID() })}>
                {vehicleSelect}
                <label>
                  Tipo
                  <select name="type">
                    {Object.entries(types).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                {field('reference', 'Referência / número')}
                {field('description', 'Descrição')}
                {field('amountMinor', 'Valor (R$)', 'number', { min: 0.01, step: 0.01 })}
                {field('occurredAt', 'Competência', 'date')}
                {field('dueDate', 'Vencimento', 'date')}
                <button disabled={busy}>Registrar obrigação</button>
              </form>
            </details>
          )}
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {['Veículo', 'Tipo', 'Referência', 'Vencimento', 'Valor', 'Saldo/Situação'].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.obligations.map(({ id, version, payload: p }) => (
                  <tr key={id}>
                    <td>{vehicles.get(p.assetId) ?? p.assetId}</td>
                    <td>{types[p.type]}</td>
                    <td>{p.reference}</td>
                    <td>{date(p.dueDate)}</td>
                    <td>{brl(p.amountMinor)}</td>
                    <td>
                      {p.paidMinor === p.amountMinor
                        ? 'Quitada'
                        : states[p.status] + ' · ' + brl(p.amountMinor - p.paidMinor)}
                      {can('obligationStatus') && p.status !== 'cancelled' && !p.paidMinor && (
                        <details>
                          <summary>Alterar situação</summary>
                          <form onSubmit={submit('obligationStatus', { id, expectedVersion: version })}>
                            <select name="status" defaultValue={p.status === 'open' ? 'contested' : 'open'}>
                              {Object.entries(states)
                                .filter(([k]) => ['open', 'contested', 'cancelled'].includes(k) && k !== p.status)
                                .map(([k, v]) => (
                                  <option key={k} value={k}>
                                    {v}
                                  </option>
                                ))}
                            </select>
                            {field('reason', 'Motivo')}
                            <button disabled={busy}>Salvar situação</button>
                          </form>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>Baixas de obrigações em aberto são registradas em Contas a Pagar.</p>
        </>
      ) : (
        <>
          {can('rental') && (
            <details>
              <summary>Novo contrato</summary>
              <form className="field-grid" onSubmit={submit('rental', { id: crypto.randomUUID() })}>
                {vehicleSelect}
                <label>
                  Cliente
                  <select name="customerId" required>
                    <option value="">Selecione</option>
                    {[...customer].map(([id, name]) => (
                      <option key={id} value={id}>
                        {name ?? id}
                      </option>
                    ))}
                  </select>
                </label>
                {field('from', 'Início', 'date')}
                {field('to', 'Fim', 'date')}
                {field('rateMinor', 'Tarifa por unidade (R$)', 'number', { min: 0.01, step: 0.01 })}
                {field('unit', 'Unidade (dia, hora, mês...)')}
                <button disabled={busy}>Cadastrar contrato</button>
              </form>
            </details>
          )}
          {data.rentals.map(({ id, version, payload: p }) => (
            <details key={id}>
              <summary>
                {vehicles.get(p.assetId) ?? p.assetId} · {customer.get(p.customerId) ?? p.customerId} · {date(p.from)} a{' '}
                {date(p.returnedAt ?? p.to)} · {states[p.status]}
              </summary>
              <p>
                {brl(p.rateMinor)} / {p.unit}
              </p>
              {can('rentalStatus') && p.status === 'active' && (
                <form className="field-grid" onSubmit={submit('rentalStatus', { id, expectedVersion: version })}>
                  <label>
                    Operação
                    <select name="operation">
                      <option value="renew">Renovar</option>
                      <option value="return">Registrar devolução</option>
                    </select>
                  </label>
                  {field('at', 'Data', 'date')}
                  {field('reason', 'Observação')}
                  <button disabled={busy}>Confirmar operação</button>
                </form>
              )}
              {can('measurement') && (
                <form
                  className="field-grid"
                  onSubmit={submit('measurement', { id: crypto.randomUUID(), rentalId: id })}
                >
                  {field('from', 'Início da medição', 'date')}
                  {field('to', 'Fim da medição', 'date')}
                  {field('quantity', 'Quantidade', 'number', { min: 0.01, step: 0.01 })}
                  {field('dueDate', 'Vencimento', 'date')}
                  <button disabled={busy}>Registrar medição</button>
                </form>
              )}
              {data.measurements
                .filter((r) => r.payload.rentalId === id)
                .map(({ id: mid, version: mv, payload: m }) => {
                  const balance = m.amountMinor - m.settlements.reduce((n, s) => n + s.amountMinor, 0);
                  return (
                    <div key={mid} className="tracking-settings">
                      <p>
                        {date(m.from)} a {date(m.to)} · {m.quantity} {p.unit} · {brl(m.amountMinor)} · Saldo{' '}
                        {brl(balance)}
                      </p>
                      {can('receive') && balance > 0 && (
                        <form className="field-grid" onSubmit={submit('receive', { id: mid, expectedVersion: mv })}>
                          {field('paymentId', 'Comprovante')}
                          {field('amountMinor', 'Valor recebido (R$)', 'number', {
                            min: 0.01,
                            max: balance / 100,
                            step: 0.01,
                          })}
                          {field('paidAt', 'Data da baixa', 'date')}
                          <button disabled={busy}>Registrar recebimento</button>
                        </form>
                      )}
                    </div>
                  );
                })}
            </details>
          ))}
          {!data.rentals.length && <p>Nenhum contrato registrado.</p>}
        </>
      )}
    </section>
  );
}
