import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { clientProfile } from '../src/client-profile.js';
export async function stageClientProfile(dataDir, profile) {
  const p = clientProfile(profile);
  await mkdir(dataDir, { recursive: true });
  if ((await readdir(dataDir)).length)
    throw Error('Provisionamento inicial exige pasta de dados vazia. Use Configurações para instalações existentes.');
  await writeFile(join(dataDir, 'client-profile.json'), JSON.stringify(p), { mode: 0o600, flag: 'wx' });
  return p;
}
export async function readInitialClientProfile(dataDir) {
  try {
    return clientProfile(JSON.parse(await readFile(join(dataDir, 'client-profile.json'), 'utf8')));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
