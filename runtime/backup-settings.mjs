import { join, resolve, relative, isAbsolute, sep } from 'node:path';
import { readFile, writeFile, realpath, stat, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

export function backupSettings(dataDir, env = process.env) {
  const file = join(dataDir, 'backup-settings.json');
  async function destination() {
    const saved = await readFile(file, 'utf8').then(JSON.parse, (e) => {
      if (e.code !== 'ENOENT') throw e;
      return {};
    });
    return Object.hasOwn(saved, 'external') ? saved.external : env.ARTISYS_FROTA_BACKUP_DIR || null;
  }
  async function configure(external) {
    if (external !== null) {
      if (typeof external !== 'string' || !isAbsolute(external)) throw Error('Escolha uma pasta absoluta existente.');
      external = await realpath(external);
      if (!(await stat(external)).isDirectory()) throw Error('Escolha uma pasta existente.');
      const root = await realpath(dataDir);
      const rel = relative(root, external);
      if (!(rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)))
        throw Error('A pasta externa precisa ficar fora dos dados do Frota.');
      const probe = join(external, '.frota-write-test-' + randomUUID());
      try {
        await writeFile(probe, '', { flag: 'wx', mode: 0o600 });
      } finally {
        await rm(probe, { force: true });
      }
    }
    const tmp = file + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(tmp, JSON.stringify({ external }), { flag: 'wx', mode: 0o600 });
      await rename(tmp, file);
    } finally {
      await rm(tmp, { force: true });
    }
    return external;
  }
  return { destination, configure };
}
