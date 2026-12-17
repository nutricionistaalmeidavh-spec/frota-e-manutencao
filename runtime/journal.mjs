import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

const digest = (previous, data) => createHash('sha256').update(previous).update(data).digest('hex');
export function openJournal(dir, name = 'starter-audit.sqlite', readOnly = false) {
  const db = new DatabaseSync(join(dir, name), { readOnly });
  if (!readOnly)
    db.exec('CREATE TABLE IF NOT EXISTS journal(seq INTEGER PRIMARY KEY,body TEXT NOT NULL,digest TEXT NOT NULL)');
  const latest = new Map();
  let previous = '';
  for (const row of db.prepare('SELECT * FROM journal ORDER BY seq').iterate()) {
    if (digest(previous, row.body) !== row.digest) {
      db.close();
      throw Error('Auditoria de partida inconsistente. Preserve os arquivos para revisão.');
    }
    previous = row.digest;
    const item = JSON.parse(row.body);
    latest.set(item.id, item);
  }
  function put(id, payload, { expectedVersion } = {}) {
    const version = latest.get(id)?.version ?? 0;
    if (expectedVersion !== version) throw Error('Versão de auditoria inválida.');
    const body = JSON.stringify({ id, payload, version: version + 1 });
    const hash = digest(previous, body);
    db.prepare('INSERT INTO journal(body,digest) VALUES (?,?)').run(body, hash);
    previous = hash;
    latest.set(id, JSON.parse(body));
    return JSON.parse(body);
  }
  return {
    putRecord: (_, id, p, o) => put(id, p, o),
    getRecord: (_, id) => structuredClone(latest.get(id)),
    listRecords: () => structuredClone([...latest.values()]),
    import(rows) {
      for (const row of rows) {
        const current = latest.get(row.id);
        if (!current) put(row.id, row.payload, { expectedVersion: 0 });
        else if (
          current.payload.result === 'Pendente de verificação' &&
          row.payload.result !== current.payload.result &&
          current.payload.assetId === row.payload.assetId &&
          current.payload.deviceId === row.payload.deviceId &&
          current.payload.action === row.payload.action &&
          current.payload.at === row.payload.at
        )
          put(row.id, row.payload, { expectedVersion: current.version });
      }
    },
    reconcileInterrupted() {
      for (const row of latest.values()) {
        if (row.payload.result === 'Pendente de verificação') {
          put(
            row.id,
            {
              ...row.payload,
              result: 'Resultado incerto · operação interrompida; verifique o veículo',
              finishedAt: new Date().toISOString(),
            },
            { expectedVersion: row.version },
          );
        }
      }
    },
    close: () => db.close(),
  };
}
