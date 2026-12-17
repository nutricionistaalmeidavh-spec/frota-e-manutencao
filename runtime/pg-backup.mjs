import { access, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
const exec = promisify(execFile);
export function gpsBackupProvider(env = process.env) {
  const provider = async (dir, id) => {
    if (!/^daily-\d{4}-\d{2}-\d{2}$/.test(id)) throw Error('Identificador inválido');
    const win = process.platform === 'win32';
    const bin =
      env.FROTA_PG_BIN ||
      (win ? join(env.ProgramFiles || 'C:\\Program Files', 'ArtiSys Tracking', 'postgres', 'bin') : '');
    if (!bin) return null;
    const dump = join(bin, win ? 'pg_dump.exe' : 'pg_dump');
    try {
      await access(dump);
    } catch (e) {
      if (!env.FROTA_PG_BIN && e.code === 'ENOENT') return null;
      throw Error('pg_dump indisponível');
    }
    let password;
    if (env.FROTA_PG_BACKUP_SECRET_FILE) password = (await readFile(env.FROTA_PG_BACKUP_SECRET_FILE, 'utf8')).trim();
    else if (win) {
      try {
        const ps = join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        password = (
          await exec(
            ps,
            [
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              "$ErrorActionPreference='Stop';$s=ConvertTo-SecureString ([IO.File]::ReadAllText((Join-Path $env:LOCALAPPDATA 'ArtiSys-GPS-backup.dpapi')));(New-Object Net.NetworkCredential('', $s)).Password",
            ],
            { timeout: 10000, windowsHide: true },
          )
        ).stdout.trim();
      } catch {
        throw Error(
          'Credencial de backup GPS ausente. Execute Renew no instalador GPS atualizado com a conta do serviço.',
        );
      }
    }
    if (!password) throw Error('Credencial de backup GPS ausente');
    const name = id + '-gps.dump',
      path = join(dir, name),
      tmp = path + '.tmp';
    try {
      await exec(
        dump,
        ['-h', '127.0.0.1', '-p', '55432', '-U', 'artisys_backup', '-w', '-Fc', '-f', tmp, 'artisys_tracking'],
        { env: { ...env, PGPASSWORD: password }, timeout: 600000, windowsHide: true },
      );
      await exec(join(bin, win ? 'pg_restore.exe' : 'pg_restore'), ['--list', tmp], {
        timeout: 60000,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
      });
      const h = createHash('sha256');
      for await (const chunk of createReadStream(tmp)) h.update(chunk);
      await rename(tmp, path);
      await writeFile(path + '.sha256', h.digest('hex'), { mode: 0o600 });
      return name;
    } catch {
      throw Error('Não foi possível gerar/verificar o dump PostgreSQL da mesma execução. Backup SQLite preservado.');
    } finally {
      await rm(tmp, { force: true });
    }
  };
  provider.available = async () => {
    const win = process.platform === 'win32';
    const bin =
      env.FROTA_PG_BIN ||
      (win ? join(env.ProgramFiles || 'C:\\Program Files', 'ArtiSys Tracking', 'postgres', 'bin') : '');
    if (!bin) return false;
    try {
      await access(join(bin, win ? 'pg_dump.exe' : 'pg_dump'));
      return true;
    } catch (e) {
      if (!env.FROTA_PG_BIN && e.code === 'ENOENT') return false;
      throw e;
    }
  };
  return provider;
}
