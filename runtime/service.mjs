import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, access, writeFile, rename, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createStandaloneHost } from './host.mjs';
import { createMobileAccess } from './mobile-access.mjs';
import { createPrivateGps } from './private-gps.mjs';
import { createTraccarClient } from './traccar-client.mjs';
import { gpsBackupProvider } from './pg-backup.mjs';
import { supervise } from './supervisor.mjs';
import { publishLocalService } from './local-rpc.mjs';
import { dpapiStorage } from './dpapi-storage.mjs';
import { commercialLicense, licensedBackend } from './commercial-license.mjs';
import { diagnostics } from './diagnostics.mjs';
import { backupSettings } from './backup-settings.mjs';

const exec = promisify(execFile);
export function serviceConfig(env = process.env, dataDir, storage) {
  let cached,
    expires = 0;
  return async () => {
    if (dataDir && storage && !env.FROTA_TOKEN_FILE) {
      try {
        const d = JSON.parse(await readFile(join(dataDir, 'tracking-config.json'), 'utf8'));
        if (cached?.encrypted === d.token && cached.publicUrl === (d.publicUrl ?? '')) return cached;
        cached = {
          encrypted: d.token,
          token: storage.decryptString(Buffer.from(d.token, 'base64')),
          publicUrl: d.publicUrl ?? '',
        };
        expires = Date.now() + 60000;
        return cached;
      } catch {}
    }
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
  storage,
  required = false,
  version = null,
  getConfig = serviceConfig(process.env, dataDir, storage),
  notify = console.warn,
  localRpc = false,
  autoMobile = true,
}) {
  if (!dataDir) throw Error('Defina FROTA_DATA_DIR com o diretório de dados já inicializado.');
  await access(join(dataDir, 'artisys-frota-manutencao.sqlite'));
  const maintenance = await access(join(dataDir, 'update-maintenance.json')).then(
    () => true,
    (e) => {
      if (e.code === 'ENOENT') return false;
      throw e;
    },
  );
  if (maintenance) {
    if (!localRpc) throw Error('Atualização coordenada em andamento.');
    // No database, scheduling, mobile access or relay is opened during the probe.
    const close = await publishLocalService({
      dataDir,
      backend: {},
      control: () => {},
      license: { required },
      storage,
      version,
      maintenance: true,
    });
    return {
      status: { maintenance: true },
      close,
      newCode: () => {
        throw Error('Atualização em andamento.');
      },
    };
  }
  const relay = createPrivateGps(dataDir);
  let statusCache,
    statusAt = 0;
  const serviceControl = async (action) => {
    if (action !== 'status') throw Error('Administre os serviços GPS pelo Windows.');
    if (process.platform !== 'win32') return { supported: false, relay: relay.status() };
    if (!statusCache || Date.now() - statusAt > 15000) {
      const ps = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const command =
        "$r=@{};foreach($n in @('ArtiSysTracking','ArtiSysTrackingPostgres','ArtiSysTrackingTunnel')){$s=Get-Service $n -ErrorAction SilentlyContinue;if($s){$r[$n]=[string]$s.Status}else{$r[$n]='NotInstalled'}};$r|ConvertTo-Json -Compress";
      try {
        statusCache = JSON.parse(
          (await exec(ps, ['-NoProfile', '-NonInteractive', '-Command', command], { timeout: 8000, windowsHide: true }))
            .stdout,
        );
        statusAt = Date.now();
      } catch {
        statusCache = { supported: true, unavailable: true };
      }
    }
    return { ...statusCache, relay: relay.status() };
  };
  const api = createTraccarClient({ getConfig, serviceControl });
  const host = await createStandaloneHost({ dataDir, trackingApi: api });
  const license = commercialLicense({ required, root: dataDir, storage });
  const backend = licensedBackend(host.backend, license);
  const mobile = createMobileAccess({
    dataDir: join(dataDir, 'service-tls'),
    distDir: fileURLToPath(new URL('../dist/', import.meta.url)),
    backend,
    storage,
  });
  const backupPrefs = backupSettings(dataDir);
  const mobilePreference = join(dataDir, 'service-mobile.json');
  const startMobile = () => mobile.start({ host: lan ? '0.0.0.0' : '127.0.0.1', port });
  let stop,
    closeRpc,
    closed = false;
  async function control({ name, auth, input } = {}) {
    const session = await backend.validate(auth ?? {});
    if (!session?.user?.roles?.includes('admin')) throw Error('Somente administrador.');
    if (name === 'backup.status') return { external: await backupPrefs.destination(), health: stop?.status() };
    if (name === 'backup.configure')
      return { external: await backupPrefs.configure(input?.external ?? null), health: stop?.status() };
    if (name === 'mobile.status') return mobile.status();
    if (name === 'mobile.start') {
      const status = await startMobile();
      if (localRpc)
        try {
          await writeFile(mobilePreference + '.tmp', '{"enabled":true}', { mode: 0o600 });
          await rename(mobilePreference + '.tmp', mobilePreference);
        } catch (e) {
          await mobile.stop();
          throw e;
        }
      return status;
    }
    if (name === 'mobile.stop') {
      await rm(mobilePreference, { force: true });
      await mobile.stop();
      return mobile.status();
    }
    if (name === 'mobile.newCode') return mobile.newCode();
    if (name === 'relay.change') {
      await relay.change(input);
      return relay.status();
    }
    if (name === 'relay.status') return relay.status();
    if (name === 'tracking.diagnose') return diagnostics(api, relay);
    throw Error('Operação de serviço não permitida.');
  }
  const close = async () => {
    if (closed) return;
    closed = true;
    stop?.();
    relay.stop();
    await closeRpc?.();
    await mobile.stop();
    await host.close();
  };
  try {
    if (localRpc) closeRpc = await publishLocalService({ dataDir, backend, control, license, storage, version });
    if (autoMobile) await startMobile();
    else if ((await readFile(mobilePreference, 'utf8').then(JSON.parse, () => ({}))).enabled) {
      try {
        await startMobile();
      } catch (e) {
        notify('Acesso móvel: ' + e.message);
      }
    }
    await relay.restore();
    stop = supervise(host, join(dataDir, 'backups'), notify, getConfig, {
      gpsBackup: gpsBackupProvider(),
      external: backupPrefs.destination,
    });
    return { status: mobile.status(), close, newCode: () => mobile.newCode().pairingCode };
  } catch (e) {
    await close();
    throw e;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const managed = process.argv.includes('--managed');
  const service = await startService({
    dataDir: process.env.FROTA_DATA_DIR,
    lan: process.argv.includes('--lan'),
    storage: process.platform === 'win32' ? dpapiStorage() : undefined,
    required: pkg.frotaEdition === 'commercial',
    version: pkg.version,
    localRpc: true,
    autoMobile: !managed,
  });
  console.log('Servidor Frota iniciado.', service.status.url ?? 'Acesso móvel desativado.');
  if (!managed && process.stdin.isTTY) {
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
