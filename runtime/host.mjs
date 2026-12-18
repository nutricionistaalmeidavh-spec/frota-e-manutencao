import { AsyncLocalStorage } from 'node:async_hooks';
import { credentials, installationId } from './credentials.mjs';
import { readInitialClientProfile } from './client-provision.mjs';
import { claimDirectory } from './coordination.mjs';
import { openJournal } from './journal.mjs';
import { mkdir, readdir, copyFile, stat, rename, rm, readFile, writeFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { loadSqlMigrations, openProductPersistence } from '../shared/persistence-node.mjs';
import { createFleetMaintenancePresentation } from '../src/presentation.js';
import { createRpcBackend } from './backend.mjs';
const PID = 'fleet-maintenance',
  DB = 'artisys-frota-manutencao.sqlite',
  fdir = fileURLToPath(new URL('../migrations/frota/', import.meta.url)),
  mdir = fileURLToPath(new URL('../migrations/manutencao/', import.meta.url));
const safeId = (id) => {
  if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id))
    throw Error('Identificador de backup inválido.');
  return id;
};
const hash = async (path) =>
  createHash('sha256')
    .update(await readFile(path))
    .digest('hex');
function validate(path, migrations) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (
      db
        .prepare('PRAGMA integrity_check')
        .all()
        .some((r) => r.integrity_check !== 'ok')
    )
      throw Error('Backup SQLite corrompido.');
    if (db.prepare("SELECT value FROM __artisys_meta WHERE key='product_id'").get()?.value !== PID)
      throw Error('Backup de outro produto.');
    for (const m of migrations) {
      const r = db.prepare('SELECT checksum FROM __artisys_migrations WHERE id=?').get(m.id);
      if (!r || r.checksum !== createHash('sha256').update(m.sql).digest('hex'))
        throw Error('Migration incompatível no backup.');
    }
  } finally {
    db.close();
  }
}
export async function createStandaloneHost({ dataDir, backupDir = join(dataDir, 'backups'), trackingApi } = {}) {
  await mkdir(dataDir, { recursive: true });
  await mkdir(backupDir, { recursive: true });
  const authors = new AsyncLocalStorage();
  const dbPath = join(dataDir, DB),
    m = await loadSqlMigrations([
      { namespace: 'frota', dir: fdir },
      { namespace: 'manutencao', dir: mdir },
    ]),
    open = () => openProductPersistence({ dbPath, productId: PID, migrations: m, getActor: () => authors.getStore() });
  const release = claimDirectory(dataDir);
  try {
    const exists = await lstat(dbPath).then(
      () => true,
      (e) => {
        if (e.code === 'ENOENT') return false;
        throw e;
      },
    );
    const profile = exists ? null : await readInitialClientProfile(dataDir);
    let cur = await open(),
      tail = Promise.resolve();
    if (profile)
      try {
        await cur.putRecord(
          'fleet-maintenance.company',
          'company',
          { ...profile.company, id: 'company' },
          { expectedVersion: 0 },
        );
      } catch (e) {
        await cur.close();
        throw e;
      }
    const serial = (fn) => {
      const next = tail.then(fn);
      tail = next.catch(() => {});
      return next;
    };
    const journal = openJournal(dataDir);
    journal.import(await cur.listRecords('tracking.starter-log'));
    journal.reconcileInterrupted();
    const p = { productId: PID, withActor: (actor, fn) => authors.run(actor, fn) };
    for (const n of [
      'putRecord',
      'getRecord',
      'listRecords',
      'pageRecords',
      'listCollections',
      'softDeleteRecord',
      'purgeRecord',
      'recordHistory',
      'auditRecords',
      'schemaState',
      'select',
      'aggregate',
      'latest',
      'selectHistory',
      'putMany',
      'health',
    ])
      p[n] = (...args) =>
        serial(() => (args[0] === 'tracking.starter-log' && journal[n] ? journal[n](...args) : cur[n](...args)));
    async function closed(fn) {
      const old = cur;
      await old.close();
      cur = null;
      try {
        return await fn();
      } finally {
        cur = await open();
        journal.import(await cur.listRecords('tracking.starter-log'));
      }
    }
    async function snapshot(id) {
      safeId(id);
      const path = join(backupDir, id + '.sqlite'),
        temp = path + '.' + randomUUID() + '.tmp';
      try {
        await copyFile(dbPath, temp);
        validate(temp, m);
        await copyFile(temp, path, 1);
        const auditFile = join(backupDir, id + '.journal');
        await copyFile(join(dataDir, 'starter-audit.sqlite'), auditFile, 1);
        await writeFile(auditFile + '.sha256', await hash(auditFile), { flag: 'wx' });
        await writeFile(path + '.sha256', await hash(path), { flag: 'wx' });
        return { id, createdAt: (await stat(path)).mtime.toISOString(), path };
      } finally {
        await rm(temp, { force: true });
      }
    }
    const r = {
      createBackup: ({ id = 'backup-' + Date.now() } = {}) => serial(() => closed(() => snapshot(id))),
      async listBackups() {
        return Promise.all(
          (await readdir(backupDir))
            .filter((n) => /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}\.sqlite$/.test(n))
            .sort()
            .reverse()
            .map(async (n) => ({
              id: n.slice(0, -7),
              createdAt: (await stat(join(backupDir, n))).mtime.toISOString(),
            })),
        );
      },
      validateBackup: (id) =>
        serial(async () => {
          safeId(id);
          const path = join(backupDir, id + '.sqlite');
          validate(path, m);
          if ((await readFile(path + '.sha256', 'utf8')).trim() !== (await hash(path)))
            throw Error('Checksum de backup inválido.');
          const auditFile = join(backupDir, id + '.journal');
          if ((await readFile(auditFile + '.sha256', 'utf8')).trim() !== (await hash(auditFile)))
            throw Error('Checksum de auditoria inválido.');
          const source = openJournal(backupDir, id + '.journal', true);
          source.close();
          return true;
        }),
      restoreBackup: (id) =>
        serial(async () => {
          safeId(id);
          if (/^daily-/.test(id)) {
            const pairedGps = await lstat(join(backupDir, id + '-gps.dump')).catch((e) => {
              if (e.code !== 'ENOENT') throw e;
              return null;
            });
            if (pairedGps) throw Error('Conjunto com GPS: use a restauração coordenada offline.');
          }
          const path = join(backupDir, id + '.sqlite');
          if (!(await lstat(path)).isFile()) throw Error('Backup inválido.');
          const temp = join(dataDir, 'restore-' + randomUUID() + '.tmp');
          try {
            await copyFile(path, temp);
            const checksum = await readFile(path + '.sha256', 'utf8').catch((e) => {
              if (e.code === 'ENOENT') return null;
              throw e;
            });
            if (checksum && checksum.trim() !== (await hash(temp))) throw Error('Checksum do backup inválido.');
            validate(temp, m);
            const auditFile = join(backupDir, id + '.journal');
            const auditHash = await readFile(auditFile + '.sha256', 'utf8').catch((e) => {
              if (e.code !== 'ENOENT') throw e;
            });
            if (auditHash != null) {
              if (auditHash.trim() !== (await hash(auditFile))) throw Error('Checksum de auditoria inválido.');
              const source = openJournal(backupDir, id + '.journal', true);
              try {
                journal.import(source.listRecords());
                journal.reconcileInterrupted();
              } finally {
                source.close();
              }
            }
            return await closed(async () => {
              await snapshot('safety-' + Date.now() + '-' + randomUUID());
              await rename(temp, dbPath);
              return { restored: true, backupId: id };
            });
          } finally {
            await rm(temp, { force: true });
          }
        }),
    };
    r.signed = credentials({ installation: await installationId(dataDir), persistence: p, api: trackingApi });
    const presentation = createFleetMaintenancePresentation({ persistence: p, recovery: r, trackingApi });
    return {
      persistence: p,
      recovery: r,
      presentation,
      backend: createRpcBackend({ presentation, runAs: (actor, fn) => authors.run(actor, fn) }),
      close: () =>
        serial(async () => {
          const old = cur;
          cur = null;
          if (old) {
            try {
              journal.close();
              await old.close();
            } finally {
              release();
            }
          }
        }),
    };
  } catch (err) {
    release();
    throw err;
  }
}
