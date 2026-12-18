import React, { useEffect, useState } from 'react';
import { clientProfile } from '../src/client-profile.js';
import { preparePhoto } from './commercial-evidence.jsx';
const blank = { name: '', taxId: '', address: '', phone: '', email: '', logo: null, whiteLabel: false };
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
      <div className="panel-actions">
        <label>
          Importar perfil do cliente
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setError('');
              setMessage('');
              try {
                if (file.size > 150000) throw Error('Perfil muito grande.');
                setDraft({ ...blank, ...clientProfile(JSON.parse(await file.text())).company });
                setMessage('Perfil carregado. Confira os dados e salve para aplicar.');
              } catch (error) {
                setError(error.message);
              }
            }}
          />
        </label>
        <button
          type="button"
          className="secondary"
          disabled={!draft.name.trim() || busy}
          onClick={() => {
            try {
              const { name, taxId, address, phone, email, logo } = draft;
              const data = clientProfile({
                schema: 1,
                product: 'fleet-maintenance',
                company: { name, taxId, address, phone, email, logo },
              });
              const href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
              const a = document.createElement('a');
              a.href = href;
              a.download = 'perfil-frota.json';
              a.click();
              setTimeout(() => URL.revokeObjectURL(href), 1000);
            } catch (error) {
              setError(error.message);
            }
          }}
        >
          Exportar perfil
        </button>
      </div>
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
          <input
            type="checkbox"
            checked={draft.whiteLabel === true}
            onChange={(e) => change('whiteLabel', e.target.checked)}
            disabled={busy}
          />{' '}
          Personalizar marca no aplicativo
        </label>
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
