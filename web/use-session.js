import { useEffect, useState } from 'react';
import { createBrowserPersistence, createBrowserRecovery } from '../shared/persistence-browser.mjs';
import { createFleetMaintenancePresentation } from '../src/presentation.js';
import { createRpcBackend } from '../runtime/backend.mjs';
import { createMobileBackend } from './mobile-client.mjs';

async function makeBackend() {
  if (globalThis.artisys) return globalThis.artisys;
  if (globalThis.__ARTISYS_REMOTE__) return createMobileBackend();
  const persistence = createBrowserPersistence({ productId: 'fleet-maintenance' });
  const recovery = createBrowserRecovery(persistence);
  return createRpcBackend({ presentation: createFleetMaintenancePresentation({ persistence, recovery }) });
}

/** Conexão com o sistema (desktop, celular ou navegador), pareamento, entrada e saída. */
export function useSession({ busy, setBusy, setError, onLogout }) {
  const [backend, setBackend] = useState(null),
    [hasUsers, setHasUsers] = useState(null);
  const [needsPairing, setNeedsPairing] = useState(false),
    [pairCode, setPairCode] = useState('');
  const [credentials, setCredentials] = useState({ username: 'admin', password: '' });
  const [auth, setAuth] = useState(null);
  useEffect(() => {
    let alive = true;
    makeBackend()
      .then(async (b) => {
        if (b.paired && !b.paired()) {
          if (alive) {
            setBackend(b);
            setHasUsers(true);
            setNeedsPairing(true);
          }
          return;
        }
        try {
          const state = await b.authState();
          if (alive) {
            setHasUsers(state.hasUsers);
            setBackend(b);
          }
        } catch (e) {
          if (b.paired) {
            b.forget();
            if (alive) {
              setBackend(b);
              setHasUsers(true);
              setNeedsPairing(true);
            }
          } else throw e;
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, []);
  async function submitPair(e) {
    e.preventDefault();
    if (!backend || busy) return;
    setBusy(true);
    setError('');
    try {
      await backend.pair(pairCode);
      const s = await backend.authState();
      setHasUsers(s.hasUsers);
      setNeedsPairing(false);
      setPairCode('');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function authenticate(e) {
    e.preventDefault();
    if (busy || !backend) return;
    setBusy(true);
    setError('');
    try {
      if (!hasUsers) {
        await backend.bootstrap(credentials);
        setHasUsers(true);
      }
      const session = await backend.login(credentials);
      setAuth({
        sessionId: session.session.id,
        token: session.token,
        roles: session.session.roles ?? [],
        userId: session.session.userId,
      });
    } catch (e) {
      if (backend.paired && !backend.paired()) setNeedsPairing(true);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    if (!backend || !auth) return;
    try {
      await backend.logout(auth);
    } catch {}
    setAuth(null);
    onLogout();
    setError('');
    setCredentials((c) => ({ ...c, password: '' }));
  }
  return {
    backend,
    hasUsers,
    needsPairing,
    pairCode,
    setPairCode,
    credentials,
    setCredentials,
    auth,
    submitPair,
    authenticate,
    logout,
  };
}
