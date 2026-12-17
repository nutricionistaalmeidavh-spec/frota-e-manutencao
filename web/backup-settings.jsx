import React, { useEffect, useState } from 'react';
const date = (value) => (value ? new Date(value).toLocaleString('pt-BR') : 'Aguardando');
export function BackupSettings({ auth }) {
  const api = globalThis.artisys?.backups;
  const [data, setData] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    if (!api) return;
    let alive = true;
    const refresh = () =>
      api
        .status(auth)
        .then((x) => {
          if (alive) setData(x);
        })
        .catch((e) => {
          if (alive) setError(e.message);
        });
    void refresh();
    const timer = setInterval(refresh, 15000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [api, auth]);
  if (!api) return null;
  async function change(clear) {
    setBusy(true);
    setError('');
    try {
      const x = await api.configure(auth, clear);
      if (x) setData(x);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="content-panel">
      <h2>Saúde do servidor e backup externo</h2>
      <p>Destino adicional: {data?.external || 'Não configurado'}. A cópia diária local permanece ativa.</p>
      <p>
        Última cópia verificada: {date(data?.health?.lastBackup)} · Última consulta GPS: {date(data?.health?.lastPoll)}
      </p>
      {data?.health?.backupError && <p role="alert">Backup: {data.health.backupError}</p>}
      {data?.health?.trackingError && <p role="alert">GPS: {data.health.trackingError}</p>}
      <div className="panel-actions">
        <button disabled={busy} onClick={() => change(false)}>
          Escolher pasta externa
        </button>
        {data?.external && (
          <button
            disabled={busy}
            className="secondary"
            onClick={() => {
              if (confirm('Desativar novas cópias externas? Os arquivos existentes serão preservados.')) change(true);
            }}
          >
            Desativar destino externo
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
