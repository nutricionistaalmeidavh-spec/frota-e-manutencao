import { validateRecoveryManifest } from './backup-set.mjs';
import { randomUUID } from 'node:crypto';
import { copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

async function digest(path) {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(path)) h.update(chunk);
  return h.digest('hex');
}
/** Offline recovery: caller must have exclusive host access and stopped GPS ingress. */
export async function restoreCoordinated({ sourceDir, id, backupDir, host, gps, confirm }) {
  if (confirm !== id) throw Error('Confirme o identificador exato do conjunto.');
  const manifest = await validateRecoveryManifest(sourceDir, id);
  if (manifest.includesGps && (!gps?.capture || !gps?.restore || !gps?.validate))
    throw Error('Provedor de recuperação GPS obrigatório.');
  const staged = 'recovery-' + randomUUID(),
    safety = 'safety-set-' + randomUUID();
  for (const entry of manifest.files) {
    const suffix = entry.name.slice(id.length);
    const target = join(backupDir, staged + suffix);
    await copyFile(join(sourceDir, entry.name), target, 1);
    const hash = await digest(target);
    if (hash !== entry.sha256) throw Error('Arquivo alterado durante a cópia.');
    await writeFile(target + '.sha256', hash, { flag: 'wx', mode: 0o600 });
  }
  await host.recovery.validateBackup(staged);
  const targetGps = join(backupDir, staged + '-gps.dump'),
    safetyGps = join(backupDir, safety + '-gps.dump');
  if (manifest.includesGps) await gps.validate(targetGps);
  await host.recovery.createBackup({ id: safety });
  if (manifest.includesGps) {
    await gps.capture(safetyGps);
    await gps.validate(safetyGps);
    await writeFile(safetyGps + '.sha256', await digest(safetyGps), { flag: 'wx', mode: 0o600 });
  }
  let appliedGps = false;
  try {
    if (manifest.includesGps) {
      await gps.restore(targetGps);
      appliedGps = true;
    }
    await host.recovery.restoreBackup(staged);
  } catch (error) {
    const rollback = await Promise.allSettled([
      ...(appliedGps ? [gps.restore(safetyGps)] : []),
      host.recovery.restoreBackup(safety),
    ]);
    if (rollback.some((r) => r.status === 'rejected'))
      throw Error('Falha na reversão do conjunto. Mantenha os serviços parados. Cópia de segurança: ' + safety, {
        cause: error,
      });
    throw Error('Restauração cancelada; cópia de segurança: ' + safety, { cause: error });
  }
  return { restored: true, id, safety, includesGps: manifest.includesGps };
}
