// Offline issuer utility. Never ship a private key in the desktop bundle.
import { readFile, writeFile } from 'node:fs/promises';
import { sign, createPrivateKey, createPublicKey } from 'node:crypto';
import { validateDocument } from '../runtime/credentials.mjs';
const [input, keyPath, output] = process.argv.slice(2);
if (!output) throw Error('Informe documento JSON, chave privada Ed25519 e arquivo de saída.');
const data = await readFile(input),
  item = JSON.parse(data);
const key = createPrivateKey(await readFile(keyPath));
const document = { data: data.toString('base64'), signature: sign(null, data, key).toString('base64') };
validateDocument(document, item.kind, createPublicKey(key).export({ format: 'pem', type: 'spki' }), item.installation);
await writeFile(output, JSON.stringify(document), { flag: 'wx', mode: 0o600 });
