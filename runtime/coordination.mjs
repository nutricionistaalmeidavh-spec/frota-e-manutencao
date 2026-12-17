import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
export function claimDirectory(dir) {
  const lock = new DatabaseSync(join(dir, 'runtime.lock.sqlite'));
  try {
    lock.exec('BEGIN EXCLUSIVE');
  } catch {
    lock.close();
    throw Error('Este banco já está em uso pelo servidor ou pelo desktop.');
  }
  return () => lock.close();
}
