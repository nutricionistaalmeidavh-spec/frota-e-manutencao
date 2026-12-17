import React, { useEffect, useRef, useState } from 'react';
import { updatePromptKey, shouldShowUpdatePrompt } from './update-prompt.mjs';
import './updater.css';

export function UpdaterPanel() {
  const api = globalThis.artisys?.updates;
  const dialog = useRef(null);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dismissedKey, setDismissedKey] = useState(null);
  const [interactive, setInteractive] = useState(false);
  useEffect(() => {
    if (!api) return;
    let mounted = true,
      received = false;
    const unsub = api.onStatus((s) => {
      received = true;
      if (mounted) setStatus(s);
    });
    api
      .status()
      .then((s) => {
        if (mounted && !received) setStatus(s);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      unsub();
    };
  }, [api]);
  const visible = shouldShowUpdatePrompt(status, dismissedKey, interactive);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (visible && !el.open) el.showModal();
    if (!visible && el.open) el.close();
  }, [visible]);
  if (!api) return null;
  const phase = status?.phase;
  const locked = busy || ['downloading', 'installing'].includes(phase);
  const dismiss = () => {
    if (locked) return;
    setDismissedKey(updatePromptKey(status));
    setInteractive(false);
  };
  const action = async (kind) => {
    setInteractive(true);
    setDismissedKey(null);
    setBusy(true);
    try {
      await api[kind]();
    } catch {
      setStatus((s) => ({ ...s, phase: 'error', message: 'Não foi possível atualizar. Tente novamente.' }));
    } finally {
      setBusy(false);
    }
  };
  const title =
    phase === 'available'
      ? `Frota ${status.availableVersion} disponível`
      : phase === 'downloaded'
        ? 'Atualização pronta'
        : phase === 'downloading'
          ? 'Baixando atualização'
          : phase === 'installing'
            ? 'Instalando atualização'
            : 'Atualização';
  return (
    <>
      {!visible && ['available', 'downloaded'].includes(phase) && (
        <button type="button" className="frota-updater-reopen" onClick={() => setDismissedKey(null)}>
          Atualização disponível
        </button>
      )}
      <dialog
        ref={dialog}
        className="frota-updater"
        aria-labelledby="frota-update-title"
        aria-describedby="frota-update-description"
        onCancel={(event) => {
          event.preventDefault();
          dismiss();
        }}
      >
        <div className="frota-updater-icon" aria-hidden="true">
          ↑
        </div>
        <h2 id="frota-update-title">{title}</h2>
        <p id="frota-update-description" aria-live="polite">
          {phase === 'available'
            ? status.managed
              ? status.message
              : 'Uma nova versão está disponível. Deseja baixar agora?'
            : phase === 'downloaded'
              ? 'O sistema será reiniciado após criar um backup local dos seus dados.'
              : phase === 'downloading'
                ? `${status.percent ?? 0}% concluído`
                : status?.message}
        </p>
        {phase === 'downloading' && (
          <progress max={100} value={status.percent ?? 0} aria-label="Download da atualização" />
        )}
        <div className="frota-updater-actions">
          {!['downloading', 'installing'].includes(phase) && (
            <button type="button" className="frota-updater-later" disabled={busy} onClick={dismiss}>
              Depois
            </button>
          )}
          {phase === 'available' && (
            <button type="button" disabled={busy} onClick={() => action(status.managed ? 'release' : 'download')}>
              {status.managed ? 'Abrir pacotes da release' : 'Baixar agora'}
            </button>
          )}
          {phase === 'downloaded' && (
            <button type="button" disabled={busy} onClick={() => action('install')}>
              Atualizar e reiniciar
            </button>
          )}
          {phase === 'error' && (
            <button type="button" disabled={busy} onClick={() => action('check')}>
              Tentar novamente
            </button>
          )}
        </div>
      </dialog>
    </>
  );
}
