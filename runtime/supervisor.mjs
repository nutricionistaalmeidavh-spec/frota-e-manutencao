import { copyFile, readdir, rm, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

export async function dailyBackup(host, dir, now = new Date()) {
  const id = 'daily-' + now.toISOString().slice(0, 10);
  if (!(await host.recovery.listBackups()).some((b) => b.id === id)) await host.recovery.createBackup({ id });
  const names = (await readdir(dir))
    .filter((n) => /^daily-\d{4}-\d\d-\d\d\.sqlite$/.test(n))
    .sort()
    .reverse();
  for (const n of names.slice(14)) {
    await rm(join(dir, n));
    await rm(join(dir, n + '.sha256'), { force: true });
  }
  const file = join(dir, id + '.sqlite');
  const expected = (await readFile(file + '.sha256', 'utf8')).trim();
  if (
    createHash('sha256')
      .update(await readFile(file))
      .digest('hex') !== expected
  )
    throw Error('Falha na verificação do backup');
  const external = process.env.ARTISYS_FROTA_BACKUP_DIR;
  if (external && external !== dir) {
    const target = join(external, id + '.sqlite');
    const digest = async (path) =>
      createHash('sha256')
        .update(await readFile(path))
        .digest('hex');
    if ((await digest(target).catch(() => null)) !== expected) await copyFile(file, target);
    if ((await digest(target)) !== expected) throw Error('Falha na cópia externa');
    await copyFile(file + '.sha256', target + '.sha256');
  }
  return id;
}
export function supervise(host, dir, notify) {
  let stopped = false,
    timer,
    backupTimer,
    lastAlert;
  async function poll() {
    try {
      const data = await host.presentation.load('tracking');
      if (data.error) notify(data.error);
      const newest = data.alertHistory?.[0];
      if (newest && newest.id !== lastAlert) {
        if (lastAlert || Date.now() - Date.parse(newest.at) < 120000) notify(newest.assetId + ' · ' + newest.alert);
        lastAlert = newest.id;
      }
    } catch (e) {
      notify(e.message);
    }
    if (!stopped) timer = setTimeout(poll, 10000);
  }
  async function backup() {
    try {
      await dailyBackup(host, dir);
    } catch (e) {
      notify('Backup diário: ' + e.message);
    }
    if (!stopped) backupTimer = setTimeout(backup, 3600000);
  }
  void poll();
  void backup();
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(backupTimer);
  };
}
