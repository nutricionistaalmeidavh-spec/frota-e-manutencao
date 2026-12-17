import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const prefix = Buffer.from('FROTA-DPAPI1:');
const script = (mode) =>
  "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $r=[Security.Cryptography.ProtectedData]::" +
  mode +
  '($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Convert]::ToBase64String($r))';
export function dpapiStorage(fallback) {
  function transform(mode, bytes) {
    if (process.platform !== 'win32') throw Error('DPAPI requer Windows.');
    const ps = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const result = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command', script(mode)], {
      input: bytes.toString('base64'),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 1024 * 1024,
    });
    if (result.status !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(result.stdout?.trim() ?? ''))
      throw Error('Proteção de credencial Windows indisponível. Use a mesma conta do serviço.');
    return Buffer.from(result.stdout.trim(), 'base64');
  }
  const isNew = (bytes) => bytes.subarray(0, prefix.length).equals(prefix);
  return {
    isEncryptionAvailable: () => process.platform === 'win32',
    needsMigration: (bytes) => !isNew(bytes),
    encryptString: (value) => Buffer.concat([prefix, transform('Protect', Buffer.from(value, 'utf8'))]),
    decryptString: (bytes) => {
      if (isNew(bytes)) return transform('Unprotect', bytes.subarray(prefix.length)).toString('utf8');
      if (fallback) return fallback.decryptString(bytes);
      return transform('Unprotect', bytes).toString('utf8');
    },
  };
}
