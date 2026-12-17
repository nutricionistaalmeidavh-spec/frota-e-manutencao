import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { installationId } from './credentials.mjs';

const central = 'https://pdv-artisys.sistema-artisys.workers.dev';
const product = 'FROTA';
const validDate = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
export function commercialLicense({ required = false, root, storage, fetchImpl = fetch, now = Date.now } = {}) {
  if (!required)
    return {
      required: false,
      status: async () => ({ required: false, active: true }),
      activate: async () => {
        throw Error('Edição livre.');
      },
    };
  const file = join(root, 'frota-activation.bin');
  let current,
    device,
    nextCheck = 0,
    offline = false,
    queue = Promise.resolve();
  function serial(fn) {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  }
  async function load() {
    if (current) return;
    if (
      !storage?.isEncryptionAvailable() ||
      (process.platform === 'linux' && storage.getSelectedStorageBackend?.() === 'basic_text')
    )
      throw Error('Proteção de credenciais indisponível neste computador.');
    device = 'frota-' + (await installationId(root));
    let bytes;
    try {
      bytes = await readFile(file);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    if (bytes)
      try {
        const data = JSON.parse(storage.decryptString(bytes));
        if (data.product === product && data.installationId === device && data.licenseId && validDate(data.expiresAt)) {
          current = data;
          if (storage.needsMigration?.(bytes)) await save(data);
          nextCheck = 0;
          return;
        }
      } catch {
        /* A new code can replace a damaged receipt. */
      }
    current = { active: false };
  }
  async function save(data) {
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temp, storage.encryptString(JSON.stringify(data)), { mode: 0o600, flag: 'wx' });
      await rename(temp, file);
      current = data;
      offline = false;
      nextCheck = now() + 900000;
    } catch (e) {
      current = { active: false };
      await rm(temp, { force: true }).catch(() => {});
      await rm(file, { force: true }).catch(() => {});
      throw Error('Falha ao salvar ativação. Verifique o acesso à pasta de dados.', { cause: e });
    }
  }
  const view = () => ({
    required: true,
    active: current.active === true && (!current.expiresAt || Date.parse(current.expiresAt) > now()),
    offline,
    expiresAt: current.expiresAt ?? null,
  });
  async function request(path, options) {
    return fetchImpl(central + path, { ...options, redirect: 'error', signal: AbortSignal.timeout(6000) });
  }
  async function status() {
    await load();
    if (!current.licenseId || now() < nextCheck) return view();
    let data;
    try {
      const r = await request('/v1/license/status?' + new URLSearchParams({ product, installationId: device }));
      if (r.status >= 500 || r.status === 429 || r.status === 408) throw Error();
      data = r.ok ? await r.json().catch(() => null) : null;
    } catch {
      offline = true;
      nextCheck = now() + 60000;
      return view();
    }
    const active = data?.product === product && data.active === true && validDate(data.expiresAt);
    await save({ ...current, active, expiresAt: active ? data.expiresAt : current.expiresAt });
    return view();
  }
  async function activate({ email, code } = {}) {
    await load();
    email = String(email ?? '')
      .trim()
      .toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof code !== 'string' || !/^\d{6}$/.test(code))
      throw Error('Informe o e-mail e o código de seis dígitos.');
    const r = await request('/v1/activation/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ product, email, code, installationId: device }),
    }).catch(() => null);
    if (!r || r.status >= 500) throw Error('Não foi possível acessar a Central ArtiSys. Confira a internet.');
    if (!r.ok) throw Error('Ativação recusada. Confira seu e-mail, o código e a validade da licença.');
    const data = await r.json();
    const registered = typeof data.activatedAt === 'string' && Number.isFinite(Date.parse(data.activatedAt));
    if (
      data.product !== product ||
      data.accountEmail !== email ||
      typeof data.licenseId !== 'string' ||
      !data.licenseId ||
      (data.active !== true && (data.active !== undefined || !registered)) ||
      !validDate(data.expiresAt) ||
      (data.expiresAt && Date.parse(data.expiresAt) <= now())
    )
      throw Error('Licença inválida para o ArtiSys Frota.');
    await save({
      product,
      installationId: device,
      licenseId: data.licenseId,
      expiresAt: data.expiresAt,
      active: data.active === true,
    });
    if (data.active !== true) {
      // A Central atual consome o código e devolve activatedAt, mas não active.
      // Guarde o recibo inativo para consultar a instalação sem consumir outro código.
      nextCheck = 0;
      const confirmed = await status();
      if (!confirmed.active) {
        if (confirmed.offline)
          throw Error(
            'Código aceito. Reconecte à internet e reabra o Frota para confirmar a licença, sem usar outro código.',
          );
        throw Error('Licença inválida para o ArtiSys Frota.');
      }
      return confirmed;
    }
    return view();
  }
  return { required: true, status: () => serial(status), activate: (input) => serial(() => activate(input)) };
}

export function licensedBackend(backend, license) {
  if (!license.required) return backend;
  return Object.freeze(
    Object.fromEntries(
      Object.entries(backend).map(([name, method]) => [
        name,
        async (...args) => {
          if (name !== 'logout' && !(await license.status()).active)
            throw Error('Ative o ArtiSys Frota no computador principal.');
          return method(...args);
        },
      ]),
    ),
  );
}
