import { readFile, copyFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { dpapiStorage } from '../runtime/dpapi-storage.mjs';
import { createStandaloneHost } from '../runtime/host.mjs';
import { verifyReleaseDirectory, verifyDesktopArchive } from '../runtime/managed-release.mjs';

const [action, ...args] = process.argv.slice(2);
if (action === 'verify') {
  const [dir, version, edition] = args;
  const key = await readFile(new URL('../electron/update-public.pem', import.meta.url));
  console.log(JSON.stringify(await verifyReleaseDirectory(resolve(dir), key, version, edition)));
} else if (action === 'desktop') {
  await verifyDesktopArchive(...args);
} else if (action === 'health') {
  const [dir, version, edition, maintenance] = args;
  const d = JSON.parse(await readFile(join(dir, 'service-endpoint.json'), 'utf8'));
  if (!Number.isInteger(d.port) || d.port < 1 || d.port > 65535 || !d.protectedToken)
    throw Error('Canal local inválido.');
  const token = dpapiStorage().decryptString(Buffer.from(d.protectedToken, 'base64'));
  const response = await fetch('http://127.0.0.1:' + d.port + '/rpc', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ method: 'ping' }),
    signal: AbortSignal.timeout(2000),
  });
  const { result } = await response.json();
  if (
    !response.ok ||
    result?.version !== version ||
    result.required !== (edition === 'commercial') ||
    Boolean(result.maintenance) !== (maintenance === 'true')
  )
    throw Error('Servidor não confirmou a versão e edição.');
} else if (action === 'snapshot') {
  const [dataDir, id] = args;
  const host = await createStandaloneHost({ dataDir: resolve(dataDir) });
  try {
    await host.recovery.createBackup({ id });
    await host.recovery.validateBackup(id);
  } finally {
    await host.close();
  }
} else if (action === 'probe') {
  const [dataDir, id, sandbox] = args;
  await mkdir(sandbox, { recursive: false });
  // Only the isolated copy can be migrated. Live data stays untouched during preflight.
  for (const [suffix, target] of [
    ['.sqlite', 'artisys-frota-manutencao.sqlite'],
    ['.journal', 'starter-audit.sqlite'],
  ])
    await copyFile(join(dataDir, 'backups', id + suffix), join(sandbox, target), 1);
  const host = await createStandaloneHost({ dataDir: sandbox });
  try {
    await host.persistence.health();
    await host.presentation.load('overview');
  } finally {
    await host.close();
  }
} else throw Error('Ação de atualização desconhecida.');
