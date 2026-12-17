import { watchStream } from './gps-stream.mjs';
import { readdir, rm, mkdir, rename } from 'node:fs/promises';
import { exportSet, validateLocalSet, validateRecoveryManifest } from './backup-set.mjs';
import { join } from 'node:path';

export async function dailyBackup(
  host,
  dir,
  now = new Date(),
  { gpsBackup, external = process.env.ARTISYS_FROTA_BACKUP_DIR || dir } = {},
) {
  const id = 'daily-' + now.toISOString().slice(0, 10);
  const existing = await validateRecoveryManifest(dir, id).catch(() => null);
  const prior = await validateLocalSet(dir, id).catch(() => null);
  // On retry never pair yesterday's/old SQLite snapshot with a fresh GPS dump.
  const gpsExpected = !!gpsBackup && (gpsBackup.available ? await gpsBackup.available() : true);
  const needsFresh =
    !prior || (gpsExpected && !existing?.coordinated && Math.abs(now.getTime() - Date.parse(prior[0].at)) > 600000);
  if (needsFresh) {
    const names = (await readdir(dir)).filter((n) =>
      [
        id + '.sqlite',
        id + '.journal',
        id + '.sqlite.sha256',
        id + '.journal.sha256',
        id + '.json',
        id + '-gps.dump',
        id + '-gps.dump.sha256',
      ].includes(n),
    );
    if (names.length) {
      const quarantine = join(dir, 'incomplete', id + '-' + crypto.randomUUID());
      await mkdir(quarantine, { recursive: true });
      for (const name of names) await rename(join(dir, name), join(quarantine, name));
    }
    await host.recovery.createBackup({ id });
    await validateLocalSet(dir, id);
  }
  const gpsFile =
    existing?.coordinated && !needsFresh ? id + '-gps.dump' : gpsExpected ? await gpsBackup(dir, id) : null;
  await exportSet(dir, dir, id, { gpsFile, coordinated: !!gpsBackup });
  if (external !== dir) {
    await mkdir(external, { recursive: true });
    await exportSet(dir, external, id, { gpsFile, coordinated: !!gpsBackup });
  }
  const names = (await readdir(dir))
    .filter((n) => /^daily-\d{4}-\d\d-\d\d\.sqlite$/.test(n))
    .sort()
    .reverse();
  for (const n of names.slice(14)) {
    for (const suffix of [
      '.sqlite',
      '.journal',
      '.sqlite.sha256',
      '.journal.sha256',
      '.json',
      '-gps.dump',
      '-gps.dump.sha256',
    ]) {
      await rm(join(dir, n.slice(0, -7) + suffix), { force: true });
    }
  }
  return id;
}
export function supervise(host, dir, notify, getConfig, options = {}) {
  let stopped = false,
    timer,
    backupTimer,
    lastAlert;
  let pending = false,
    working = false;
  async function poll() {
    if (stopped) return;
    if (working) {
      pending = true;
      return;
    }
    clearTimeout(timer);
    working = true;
    const started = Date.now();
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
    working = false;
    if (!stopped) timer = setTimeout(poll, pending ? Math.max(250, (Date.now() - started) * 4) : 10000);
    pending = false;
  }
  async function backup() {
    try {
      await dailyBackup(host, dir, new Date(), options);
    } catch (e) {
      notify('Backup diário: ' + e.message);
    }
    if (!stopped) backupTimer = setTimeout(backup, 3600000);
  }
  const unsubscribe = getConfig ? watchStream(getConfig, poll) : null;
  void poll();
  void backup();
  return () => {
    stopped = true;
    unsubscribe?.();
    clearTimeout(timer);
    clearTimeout(backupTimer);
  };
}
