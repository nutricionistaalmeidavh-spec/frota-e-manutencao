import { optionalAlertWebhook } from './alert-webhook.mjs';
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
  if (typeof external === 'function') external = (await external()) || dir;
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
  await exportSet(dir, dir, id, { gpsFile, coordinated: true });
  if (external !== dir) {
    await mkdir(external, { recursive: true });
    await exportSet(dir, external, id, { gpsFile, coordinated: true });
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
  const reportFailure = (message) => {
    options.onError?.(message);
    notify(message);
  };
  let webhook;
  try {
    webhook = options.webhook ?? optionalAlertWebhook();
  } catch (e) {
    reportFailure('Webhook opcional: ' + e.message);
  }
  const health = {
    startedAt: new Date().toISOString(),
    lastPoll: null,
    trackingError: null,
    lastBackup: null,
    backupError: null,
  };
  let stopped = false,
    timer,
    backupTimer,
    lastAlert;
  const delivered = new Set();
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
      health.lastPoll = new Date().toISOString();
      health.trackingError =
        data.error || (data.status?.configured && !data.status?.online ? 'Servidor GPS indisponível' : null);
      if (data.error) reportFailure(data.error);
      else if (health.trackingError) options.onError?.(health.trackingError);
      // Best effort, bounded and separate from persistent local history.
      if (webhook)
        for (const alert of (data.alertHistory ?? []).slice(0, 20)) {
          if (
            alert.severity !== 'critical' ||
            alert.ack ||
            delivered.has(alert.id) ||
            Date.now() - Date.parse(alert.at) > 120000
          )
            continue;
          delivered.add(alert.id);
          if (delivered.size > 500) delivered.delete(delivered.values().next().value);
          void webhook(alert).catch(() =>
            reportFailure('Falha no webhook opcional. Alerta preservado no histórico local.'),
          );
        }
      const newest = data.alertHistory?.[0];
      if (newest && newest.id !== lastAlert) {
        if (lastAlert || Date.now() - Date.parse(newest.at) < 120000) notify(newest.assetId + ' · ' + newest.alert);
        lastAlert = newest.id;
      }
    } catch (e) {
      health.trackingError = e.message;
      reportFailure(e.message);
    }
    working = false;
    if (!stopped) timer = setTimeout(poll, pending ? Math.max(250, (Date.now() - started) * 4) : 10000);
    pending = false;
  }
  async function backup() {
    try {
      await dailyBackup(host, dir, new Date(), options);
      health.lastBackup = new Date().toISOString();
      health.backupError = null;
    } catch (e) {
      health.backupError = e.message;
      reportFailure('Backup diário: ' + e.message);
    }
    if (!stopped) backupTimer = setTimeout(backup, 3600000);
  }
  const unsubscribe = getConfig ? watchStream(getConfig, poll) : null;
  void poll();
  void backup();
  const stop = () => {
    stopped = true;
    unsubscribe?.();
    clearTimeout(timer);
    clearTimeout(backupTimer);
  };
  stop.status = () => ({ ...health });
  return stop;
}
