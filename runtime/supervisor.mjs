import { watchStream } from './gps-stream.mjs';
import { readdir, rm } from 'node:fs/promises';
import { exportSet } from './backup-set.mjs';
import { join } from 'node:path';

export async function dailyBackup(host, dir, now = new Date()) {
  const id = 'daily-' + now.toISOString().slice(0, 10);
  if (!(await host.recovery.listBackups()).some((b) => b.id === id)) await host.recovery.createBackup({ id });
  const names = (await readdir(dir))
    .filter((n) => /^daily-\d{4}-\d\d-\d\d\.sqlite$/.test(n))
    .sort()
    .reverse();
  for (const n of names.slice(14)) {
    for (const suffix of ['.sqlite', '.journal', '.sqlite.sha256', '.journal.sha256', '.json']) {
      await rm(join(dir, n.slice(0, -7) + suffix), { force: true });
    }
  }
  await exportSet(dir, process.env.ARTISYS_FROTA_BACKUP_DIR || dir, id);
  return id;
}
export function supervise(host, dir, notify, getConfig) {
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
    // Com muitos rastreadores o fluxo acorda sem parar: a pausa acompanha o custo da leitura.
    const pause = Math.max(250, (Date.now() - started) * 4);
    if (!stopped) timer = setTimeout(poll, pending ? pause : 10000);
    pending = false;
  }
  async function backup() {
    try {
      await dailyBackup(host, dir);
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
