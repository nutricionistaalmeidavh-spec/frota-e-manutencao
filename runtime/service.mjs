import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, access } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createStandaloneHost } from './host.mjs';
import { createMobileAccess } from './mobile-access.mjs';
import { createPrivateGps } from './private-gps.mjs';
import { createTraccarClient } from './traccar-client.mjs';
import { supervise } from './supervisor.mjs';

const exec = promisify(execFile);
export function serviceConfig(env = process.env) {
  let cached,
    expires = 0;
  return async () => {
    if (Date.now() < expires) return cached;
    let token = '';
    if (env.FROTA_TOKEN_FILE) token = (await readFile(env.FROTA_TOKEN_FILE, 'utf8')).trim();
    else if (process.platform === 'win32') {
      const command =
        "$s=ConvertTo-SecureString ([IO.File]::ReadAllText((Join-Path $env:LOCALAPPDATA 'ArtiSys-GPS.dpapi'))); (New-Object Net.NetworkCredential('', $s)).Password";
      try {
        const ps = join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        token = (
          await exec(ps, ['-NoProfile', '-NonInteractive', '-Command', command], { timeout: 10000, windowsHide: true })
        ).stdout.trim();
      } catch {
        token = '';
      }
    }
    cached = { token, publicUrl: env.FROTA_PUBLIC_URL ?? '' };
    expires = Date.now() + 60000;
    return cached;
  };
}
export async function startService({
  dataDir,
  port = 8787,
  lan = false,
  getConfig = serviceConfig(),
  notify = console.warn,
}) {
  if (!dataDir) throw Error('Defina FROTA_DATA_DIR com o diretório de dados já inicializado.');
  await access(join(dataDir, 'artisys-frota-manutencao.sqlite'));
  const api = createTraccarClient({ getConfig });
  const host = await createStandaloneHost({ dataDir, trackingApi: api });
  const mobile = createMobileAccess({
    dataDir: join(dataDir, 'service-tls'),
    distDir: fileURLToPath(new URL('../dist/', import.meta.url)),
    backend: host.backend,
  });
  const relay = createPrivateGps(dataDir);
  let stop;
  const close = async () => {
    stop?.();
    relay.stop();
    await mobile.stop();
    await host.close();
  };
  try {
    const status = await mobile.start({ host: lan ? '0.0.0.0' : '127.0.0.1', port });
    await relay.restore();
    stop = supervise(host, join(dataDir, 'backups'), notify, getConfig);
    return { status, close, newCode: () => mobile.newCode().pairingCode };
  } catch (e) {
    await close();
    throw e;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const service = await startService({ dataDir: process.env.FROTA_DATA_DIR, lan: process.argv.includes('--lan') });
  console.log(service.status.url, service.status.certificateFingerprint);
  if (process.stdin.isTTY) {
    console.log('Digite parear para obter um código temporário.');
    process.stdin.on('data', (input) => {
      if (input.toString().trim() === 'parear') console.log(service.newCode());
    });
  }
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.once(signal, async () => {
      await service.close();
      process.exit(0);
    });
}
