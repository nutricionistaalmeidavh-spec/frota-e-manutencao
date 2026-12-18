import { createPrivateGps } from '../runtime/private-gps.mjs';
import { diagnostics } from '../runtime/diagnostics.mjs';
import { vpnPlan, peerConfiguration } from '../runtime/vpn-plan.mjs';
import { safeStorage } from 'electron';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createTraccarClient, validateTrackingConfig } from '../runtime/traccar-client.mjs';
const exec = promisify(execFile);
const ps = process.env.SystemRoot
  ? join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : 'powershell.exe';
const literal = (s) => "'" + String(s).replaceAll("'", "''") + "'";
export function createDesktopTracking({
  dataDir,
  resourceDir,
  storage = safeStorage,
  manageRelay = true,
  vpnScript = join(resourceDir, 'provision-wireguard.ps1'),
}) {
  async function importProvisioned() {
    const command =
      "$s=ConvertTo-SecureString ([IO.File]::ReadAllText((Join-Path $env:LOCALAPPDATA 'ArtiSys-GPS.dpapi'))); (New-Object Net.NetworkCredential('', $s)).Password";
    const { stdout } = await exec(ps, ['-NoProfile', '-NonInteractive', '-Command', command], {
      windowsHide: true,
      timeout: 10000,
    });
    await configure({ token: stdout.trim(), publicUrl: (await getConfig()).publicUrl });
  }
  const file = join(dataDir, 'tracking-config.json'),
    script = join(resourceDir, 'tracking-service.ps1');
  const relay = manageRelay
    ? createPrivateGps(dataDir)
    : {
        status: () => ({ config: null, message: 'Gerenciado pelo serviço', connections: 0 }),
        change: async () => {},
        stop: () => {},
      };
  if (manageRelay) void relay.restore();
  let cachedStatus = null,
    statusAt = 0;
  async function getConfig() {
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'));
      if (!storage.isEncryptionAvailable()) return {};
      return {
        apiUrl: 'http://127.0.0.1:8082/api',
        publicUrl: saved.publicUrl,
        token: storage.decryptString(Buffer.from(saved.token, 'base64')),
      };
    } catch {
      return {};
    }
  }
  async function configure(input) {
    const config = validateTrackingConfig({ ...input, token: input.token || (await getConfig()).token });
    if (!storage.isEncryptionAvailable())
      throw Error('O Windows não disponibilizou armazenamento seguro de credenciais.');
    const candidate = createTraccarClient({ getConfig: async () => config });
    await candidate.checkAccess();
    if (!(await candidate.status()).online) throw Error('Token inválido ou servidor local indisponível.');
    await mkdir(dataDir, { recursive: true });
    const tmp = file + '.new';
    await writeFile(
      tmp,
      JSON.stringify({ publicUrl: config.publicUrl, token: storage.encryptString(config.token).toString('base64') }),
      { mode: 0o600 },
    );
    await rename(tmp, file);
  }
  async function status() {
    if (process.platform !== 'win32') return { supported: false };
    if (cachedStatus && Date.now() - statusAt < 15000) return cachedStatus;
    const command =
      "$ErrorActionPreference='Stop'; $names=@('ArtiSysTracking','ArtiSysTrackingPostgres','ArtiSysTrackingTunnel'); $r=@{}; foreach($n in $names){$s=Get-Service $n -ErrorAction SilentlyContinue; if($s){$r[$n]=[string]$s.Status}else{$r[$n]='NotInstalled'}}; $r|ConvertTo-Json -Compress";
    try {
      const { stdout } = await exec(ps, ['-NoProfile', '-NonInteractive', '-Command', command], {
        windowsHide: true,
        timeout: 8000,
      });
      cachedStatus = JSON.parse(stdout);
      statusAt = Date.now();
      return cachedStatus;
    } catch {
      return { supported: true, unavailable: true };
    }
  }
  let running = false;
  async function serviceControl(action) {
    if (action === 'diagnose') return diagnostics(api, relay);
    if (action === 'status') return { ...(await status()), relay: relay.status() };
    if (
      process.platform !== 'win32' ||
      ![
        'install',
        'start',
        'stop',
        'tunnel',
        'tunnel-stop',
        'backup',
        'restore',
        'retention',
        'retention-schedule',
        'retention-disable',
        'hardware',
        'phones',
        'renew',
      ].includes(action)
    )
      throw Error('Operação não permitida.');
    if (running) throw Error('Já existe uma operação de serviço em andamento.');
    running = true;
    try {
      const arg = '-NoProfile -ExecutionPolicy Bypass -File "' + script + '" -Action ' + action;
      const command =
        '$p=Start-Process -FilePath ' +
        literal(ps) +
        ' -ArgumentList ' +
        literal(arg) +
        ' -Verb RunAs -Wait -PassThru; exit $p.ExitCode';
      await exec(ps, ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true, timeout: 900000 });
      if (['install', 'renew'].includes(action)) await importProvisioned();
      if (action === 'phones') await relay.change(null);
      cachedStatus = null;
      return status();
    } catch {
      throw Error('A operação foi cancelada ou falhou. Confira os serviços e o log local da instalação.');
    } finally {
      running = false;
    }
  }
  let vpnBusy = false;
  async function provisionVpn(action, input) {
    if (process.platform !== 'win32' || !['install', 'remove'].includes(action))
      throw Error('VPN disponível somente no Windows.');
    if (vpnBusy) throw Error('Operação VPN em andamento.');
    const plan = action === 'install' ? vpnPlan(input) : null;
    vpnBusy = true;
    try {
      let arg = '-NoProfile -ExecutionPolicy Bypass -File "' + vpnScript + '" -Action ' + action + ' -ConfirmVpn';
      if (plan)
        arg +=
          ' -Address ' +
          plan.address +
          ' -Peer ' +
          plan.peer +
          ' -ListenPort ' +
          plan.listenPort +
          ' -PeerPublicKey ' +
          plan.peerPublicKey;
      const command =
        '$p=Start-Process -FilePath ' +
        literal(ps) +
        ' -ArgumentList ' +
        literal(arg) +
        ' -Verb RunAs -Wait -PassThru; exit $p.ExitCode';
      await exec(ps, ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true, timeout: 120000 });
      if (!plan) return { removed: true };
      const status = JSON.parse(
        await readFile(join(process.env.ProgramFiles, 'ArtiSys Frota VPN', 'public.json'), 'utf8'),
      );
      if (status.address !== plan.address || status.peer !== plan.peer || status.listenPort !== plan.listenPort)
        throw Error('Configuração VPN divergente.');
      return {
        relay: { address: plan.address, peer: plan.peer },
        serverPublicKey: status.serverPublicKey,
        peerConfiguration: peerConfiguration(plan, status.serverPublicKey),
      };
    } finally {
      vpnBusy = false;
    }
  }
  // No commissioned devices. Never accept a locally edited approval file.
  async function approveStarter() {
    throw Error('Comandos remotos desativados até homologação técnica. Use a baixa presencial após verificação.');
  }
  const api = createTraccarClient({ getConfig, configure, serviceControl, approveStarter });
  return Object.freeze({
    api,
    getConfig,
    relay,
    configure: async (input) => {
      await configure(input);
      return api.status();
    },
    status,
    serviceControl,
    provisionVpn,
  });
}
