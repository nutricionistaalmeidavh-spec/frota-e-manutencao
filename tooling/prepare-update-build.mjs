import { readFile, writeFile } from 'node:fs/promises';
import { resolvePublicReleaseChannel } from '../electron/update-policy.mjs';

const file = new URL('../package.json', import.meta.url);
const pkg = JSON.parse(await readFile(file, 'utf8'));
pkg.build.compression = 'maximum';
pkg.build.afterPack = '.release/electron-afterpack.cjs';
pkg.build.publish = [resolvePublicReleaseChannel()];
await writeFile(file, JSON.stringify(pkg, null, 2) + '\n');
console.log('Updater configurado para GitHub Releases publicas do repositorio Frota (sem secrets no cliente).');
if (process.env.FROTA_PUBLIC_KEY) {
  const { createPublicKey } = await import('node:crypto');
  const key = createPublicKey(process.env.FROTA_PUBLIC_KEY.replaceAll('\\n', '\n'));
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Chave Ed25519 necessária');
  await writeFile(
    new URL('../electron/update-public.pem', import.meta.url),
    key.export({ type: 'spki', format: 'pem' }),
  );
}
for (const kind of ['license', 'inspection']) {
  const pem = process.env['FROTA_' + kind.toUpperCase() + '_PUBLIC_KEY'];
  if (!pem) continue;
  const { createPublicKey } = await import('node:crypto');
  const key = createPublicKey(pem.replaceAll('\\n', '\n'));
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Chave Ed25519 necessária');
  await writeFile(
    new URL('../electron/' + kind + '-public.pem', import.meta.url),
    key.export({ type: 'spki', format: 'pem' }),
  );
}
