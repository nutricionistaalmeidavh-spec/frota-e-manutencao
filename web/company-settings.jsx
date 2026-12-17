import React, { useEffect, useState } from 'react';
import { preparePhoto } from './commercial-evidence.jsx';
const blank = { name: '', taxId: '', address: '', phone: '', email: '', logo: null };
export function CompanySettings({ company, backend, auth, onSaved }) {
  const [draft, setDraft] = useState({ ...blank, ...company }),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  useEffect(() => setDraft({ ...blank, ...company }), [company]);
  const change = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  return (
    <section className="content-panel p6-company">
      <h2>Identidade da empresa</h2>
      <p>Os dados abaixo serão utilizados nos orçamentos e nas ordens de serviço em PDF.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMessage('');
          setError('');
          try {
            await backend.action({ screenId: 'settings', action: 'saveCompany', input: draft, auth });
            setMessage('Identidade salva.');
            await onSaved();
          } catch (e) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="field-grid">
          {[
            ['name', 'Nome da empresa'],
            ['taxId', 'CPF/CNPJ'],
            ['address', 'Endereço'],
            ['phone', 'Telefone'],
            ['email', 'E-mail'],
          ].map(([k, l]) => (
            <label key={k}>
              {l}
              <input
                value={draft[k]}
                required={k === 'name'}
                type={k === 'email' ? 'email' : 'text'}
                onChange={(e) => change(k, e.target.value)}
                disabled={busy}
              />
            </label>
          ))}
        </div>
        <label>
          Logotipo (PNG, JPEG ou WebP)
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={busy}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setBusy(true);
              setError('');
              try {
                change('logo', await preparePhoto(f));
              } catch (e) {
                setError(e.message);
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        {draft.logo && (
          <div className="p6-logo">
            <img src={draft.logo} alt="Logotipo da empresa" />
            <button type="button" className="secondary" disabled={busy} onClick={() => change('logo', null)}>
              Remover logo
            </button>
          </div>
        )}
        <div className="panel-actions">
          <button className="primary" disabled={busy || !draft.name.trim()}>
            Salvar identidade
          </button>
        </div>
        {message && <p role="status">{message}</p>}
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
