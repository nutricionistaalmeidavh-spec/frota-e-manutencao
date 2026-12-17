import React, { useState } from 'react';
const labels = { loading: 'Carregamento', 'in-transit': 'Em viagem', delivered: 'Entregue' };
export function DriverWorkspace({ backend, auth, data, reload }) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  return (
    <section className="content-panel">
      <h2>Minhas viagens</h2>
      <button className="secondary" onClick={reload}>
        Atualizar viagens
      </button>
      {!data.assigned && <p>Solicite ao administrador o vínculo com seu cadastro de motorista.</p>}
      {data.assigned && !data.rows.length && <p>Nenhuma viagem em andamento.</p>}
      {(data.rows ?? [])
        .filter((r) => r.origin)
        .map((r) => (
          <article className="tracking-settings" key={r.id}>
            <h3>
              {r.origin} – {r.destination}
            </h3>
            <p>
              {r.cargoDescription} · Veículo {r.vehicleAssetId}
            </p>
            <p>Último evento: {labels[r.events?.at(-1)?.status] ?? 'Viagem despachada'}</p>
            <form
              className="field-grid"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const input = { ...Object.fromEntries(new FormData(form)), id: r.id, expectedVersion: r.version };
                setBusy(true);
                setMessage('');
                try {
                  await backend.action({ screenId: 'driver-workspace', action: 'event', input, auth });
                  form.reset();
                  setMessage('Evento registrado.');
                  reload();
                } catch (e) {
                  setMessage(e.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                Andamento
                <select name="status">
                  {Object.entries(labels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Local
                <input name="location" maxLength={180} />
              </label>
              <label>
                Observação
                <input name="notes" maxLength={500} />
              </label>
              <button disabled={busy}>Registrar andamento</button>
            </form>
          </article>
        ))}
      <p role="status">{message}</p>
    </section>
  );
}
