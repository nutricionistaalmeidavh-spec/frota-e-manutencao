import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { dailyBackup } from '../runtime/supervisor.mjs';
import { validateRecoveryManifest } from '../runtime/backup-set.mjs';
test('backup GPS e SQLite da mesma rodada, cópia externa e verificação de adulteração', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'frota-coord-')),
    external = join(dir, 'external');
  async function write(name, data) {
    await writeFile(join(dir, name), data);
    await writeFile(join(dir, name + '.sha256'), createHash('sha256').update(data).digest('hex'));
  }
  let calls = 0;
  try {
    const host = {
      recovery: {
        createBackup: async ({ id }) => {
          await write(id + '.sqlite', 'db');
          await write(id + '.journal', 'journal');
        },
      },
    };
    const gpsBackup = async (_, id) => {
      calls++;
      await write(id + '-gps.dump', 'gps');
      return id + '-gps.dump';
    };
    const now = new Date(),
      id = await dailyBackup(host, dir, now, { gpsBackup, external });
    assert.equal((await validateRecoveryManifest(external, id)).coordinated, true);
    await dailyBackup(host, dir, now, { gpsBackup, external });
    assert.equal(calls, 1);
    await writeFile(join(external, id + '-gps.dump'), 'alterado');
    await assert.rejects(validateRecoveryManifest(external, id), /Checksum/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
