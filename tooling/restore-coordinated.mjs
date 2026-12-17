import { createStandaloneHost } from '../runtime/host.mjs';
import { validateRecoveryManifest } from '../runtime/backup-set.mjs';
import { restoreCoordinated } from '../runtime/restore-set.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const exec = promisify(execFile);
const [data, source, id, confirmation] = process.argv.slice(2);
if (!data || !source || !id || confirmation !== id)
  throw Error(
    'Uso: node tooling/restore-coordinated.mjs <data-dir> <backup-dir> <id> <id> (serviços GPS/desktop parados).',
  );
const win = process.platform === 'win32';
const dataDir = resolve(data),
  backupDir = join(dataDir, 'backups');
const bin =
  process.env.FROTA_PG_BIN || (win ? join(process.env.ProgramFiles, 'ArtiSys Tracking', 'postgres', 'bin') : '');
const manifest = await validateRecoveryManifest(resolve(source), id);
let gps;
if (manifest.includesGps) {
  if (!bin) throw Error('Informe FROTA_PG_BIN com ferramentas PostgreSQL locais.');
  if (win) {
    const ps = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    await exec(
      ps,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "$ErrorActionPreference='Stop';foreach($name in @('ArtiSysTracking','ArtiSysTrackingTunnel','ArtiSysFrotaServer')){ $svc=Get-Service $name -ErrorAction SilentlyContinue;if($svc -and $svc.Status -ne 'Stopped'){throw ('Pare o serviço '+$name)}}",
      ],
      { timeout: 10000 },
    );
  } else if (process.env.FROTA_GPS_INGRESS_STOPPED !== 'yes')
    throw Error('Pare a entrada GPS e confirme FROTA_GPS_INGRESS_STOPPED=yes.');
  const secret =
    process.env.FROTA_PG_RESTORE_SECRET_FILE ||
    (win ? join(process.env.ProgramData, 'ArtiSys Tracking', 'pg-app.secret') : '');
  if (!secret) throw Error('Informe o arquivo protegido da credencial local PostgreSQL.');
  const password = (await readFile(secret, 'utf8')).trim();
  const env = { ...process.env, PGPASSWORD: password };
  const executable = (name) => join(bin, name + (win ? '.exe' : ''));
  const connection = ['-h', '127.0.0.1', '-p', '55432', '-U', 'artisys_tracking', '-w'];
  const run = async (name, args) => {
    try {
      return await exec(executable(name), args, {
        env,
        timeout: 1800000,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
      });
    } catch {
      throw Error(name + ' falhou. Verifique o banco PostgreSQL local e preserve os dumps.');
    }
  };
  gps = {
    validate: (path) => run('pg_restore', ['--list', path]),
    capture: (path) => run('pg_dump', [...connection, '-Fc', '-f', path, 'artisys_tracking']),
    restore: (path) =>
      run('pg_restore', [
        ...connection,
        '--clean',
        '--if-exists',
        '--single-transaction',
        '--exit-on-error',
        '-d',
        'artisys_tracking',
        path,
      ]),
  };
}
const host = await createStandaloneHost({ dataDir, backupDir });
try {
  console.log(
    await restoreCoordinated({ sourceDir: resolve(source), id, backupDir, host, gps, confirm: confirmation }),
  );
} finally {
  await host.close();
}
