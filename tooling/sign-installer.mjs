import { appendFile, readFile } from 'node:fs/promises';
import { sign, createPrivateKey } from 'node:crypto';
import { signatureMessage, checkSignature } from '../electron/signature.mjs';

const version = process.env.RELEASE_VERSION;
const path = 'release/ArtiSys-Frota-Setup-' + version + '.exe';
const privateKey = createPrivateKey(process.env.FROTA_SIGNING_KEY.replaceAll('\\n', '\n'));
if (privateKey.asymmetricKeyType !== 'ed25519') throw Error('Chave Ed25519 necessária');
const artisysSignature = sign(null, await signatureMessage(path, version), privateKey).toString('base64');
await checkSignature(path, { version, artisysSignature }, await readFile('electron/update-public.pem'));
await appendFile('release/latest.yml', '\nartisysSignature: ' + artisysSignature + '\n');
