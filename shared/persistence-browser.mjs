import { pageOptions, searchRows } from '../src/ux-performance.js';
const clone = (v) => structuredClone(v),
  req = (r) =>
    new Promise((res, rej) => {
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
export function createBrowserPersistence({ productId, dbName = `artisys-${productId}` } = {}) {
  const dbp = new Promise((res, rej) => {
      const r = indexedDB.open(dbName, 2);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains('entries')) r.result.createObjectStore('entries');
        if (!r.result.objectStoreNames.contains('backups')) r.result.createObjectStore('backups');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }),
    key = (c, id) => `r:${encodeURIComponent(c)}:${encodeURIComponent(id)}`;
  async function get(k) {
    const db = await dbp;
    return req(db.transaction('entries', 'readonly').objectStore('entries').get(k));
  }
  async function put(k, v) {
    const db = await dbp;
    return req(db.transaction('entries', 'readwrite').objectStore('entries').put(clone(v), k));
  }
  async function allKeys() {
    const db = await dbp;
    return (await req(db.transaction('entries', 'readonly').objectStore('entries').getAllKeys())).map(String);
  }
  const atomic = (c, id, expectedVersion, update) =>
    dbp.then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction('entries', 'readwrite'),
            store = tx.objectStore('entries'),
            request = store.get(key(c, id));
          let result;
          request.onsuccess = () => {
            try {
              const current = request.result,
                version = current?.version ?? 0;
              if (expectedVersion !== undefined && expectedVersion !== version) throw new Error('version conflict');
              result = update(current, version);
              store.put(clone(result), key(c, id));
            } catch (error) {
              tx.abort();
              reject(error);
            }
          };
          request.onerror = () => reject(request.error);
          tx.oncomplete = () => resolve(clone(result));
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error ?? new Error('operation aborted'));
        }),
    );
  const api = {
    productId,
    async putRecord(c, id, p, { expectedVersion } = {}) {
      return atomic(c, id, expectedVersion, (_cur, v) => ({
        collection: c,
        id,
        payload: clone(p),
        version: v + 1,
        deletedAt: null,
        updatedAt: new Date().toISOString(),
      }));
    },
    async getRecord(c, id, { includeDeleted = false } = {}) {
      const r = await get(key(c, id));
      return !r || (!includeDeleted && r.deletedAt) ? null : clone(r);
    },
    async listRecords(c, { includeDeleted = false } = {}) {
      const db = await dbp,
        prefix = `r:${encodeURIComponent(c)}:`,
        range = IDBKeyRange.bound(prefix, prefix + '\uffff');
      const out = await req(db.transaction('entries', 'readonly').objectStore('entries').getAll(range));
      return out.filter((r) => includeDeleted || !r.deletedAt).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    },
    async pageRecords(c, options = {}) {
      const { limit, offset, search } = pageOptions(options),
        rows = searchRows(await api.listRecords(c), search),
        total = rows.length,
        effectiveOffset = Math.min(offset, Math.max(0, Math.floor((total - 1) / limit) * limit));
      return { rows: rows.slice(effectiveOffset, effectiveOffset + limit), total, offset: effectiveOffset, limit };
    },
    async listCollections() {
      return [
        ...new Set((await allKeys()).filter((k) => k.startsWith('r:')).map((k) => decodeURIComponent(k.split(':')[1]))),
      ];
    },
    async softDeleteRecord(c, id, { expectedVersion } = {}) {
      return atomic(c, id, expectedVersion, (r, v) => {
        if (!r || r.deletedAt) throw new Error('not found');
        return { ...r, version: v + 1, deletedAt: new Date().toISOString() };
      });
    },
    async purgeRecord(c, id, { expectedVersion } = {}) {
      const db = await dbp;
      return new Promise((resolve, reject) => {
        const tx = db.transaction('entries', 'readwrite'),
          store = tx.objectStore('entries'),
          r = store.get(key(c, id));
        r.onsuccess = () => {
          if (!r.result || (expectedVersion !== undefined && expectedVersion !== r.result.version)) {
            tx.abort();
            reject(Error('Version conflict or not found'));
            return;
          }
          store.delete(key(c, id));
        };
        tx.oncomplete = () => resolve({ purged: true, id });
        tx.onabort = () => reject(tx.error ?? Error('operation aborted'));
        tx.onerror = () => reject(tx.error);
      });
    },
    async recordHistory() {
      return [];
    },
    async exportSnapshot() {
      const entries = [];
      for (const k of await allKeys()) entries.push({ key: k, value: await get(k) });
      return { productId, entries };
    },
    async importSnapshot(s) {
      if (s?.productId !== productId || !Array.isArray(s.entries)) throw new TypeError('Invalid snapshot.');
      const db = await dbp;
      return new Promise((resolve, reject) => {
        const tx = db.transaction('entries', 'readwrite'),
          store = tx.objectStore('entries');
        store.clear();
        for (const entry of s.entries) store.put(clone(entry.value), entry.key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('restore cancelled'));
      });
    },
    async putBackup(b) {
      const db = await dbp;
      return req(db.transaction('backups', 'readwrite').objectStore('backups').put(clone(b), b.id));
    },
    async getBackup(id) {
      const db = await dbp;
      return req(db.transaction('backups', 'readonly').objectStore('backups').get(id));
    },
    async listBackups() {
      const db = await dbp;
      return (await req(db.transaction('backups', 'readonly').objectStore('backups').getAll()))
        .map(({ id, createdAt }) => ({ id, createdAt }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async health() {
      return { ok: true, productId };
    },
  };
  return Object.freeze(api);
}
export function createBrowserRecovery(p) {
  return {
    async createBackup({ id = `backup-${Date.now()}` } = {}) {
      const existing = await p.getBackup(id);
      if (existing) throw new Error('Backup already exists.');
      const b = { id, createdAt: new Date().toISOString(), snapshot: await p.exportSnapshot() };
      await p.putBackup(b);
      return { id: b.id, createdAt: b.createdAt };
    },
    listBackups: () => p.listBackups(),
    async restoreBackup(id) {
      const b = await p.getBackup(id);
      if (!b) throw new Error('Backup not found.');
      await p.importSnapshot(b.snapshot);
      return { restored: true, backupId: id };
    },
  };
}
