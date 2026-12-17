import { verify, createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

export async function signatureMessage(file, version) {
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return Buffer.from(['artisys-frota-win-x64', version, hash.digest('hex')].join('\n'));
}
export async function checkSignature(file, info, key) {
  if (!key || !info?.artisysSignature || !file || !info.version) throw Error('Atualização sem assinatura configurada.');
  const signature = Buffer.from(info.artisysSignature, 'base64');
  if (!verify(null, await signatureMessage(file, info.version), key, signature))
    throw Error('Assinatura do instalador inválida.');
}
