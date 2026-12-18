import { createHash, createPublicKey, sign, verify } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, open } from 'node:fs/promises';
import { join } from 'node:path';

const product = 'fleet-maintenance';
const edition = 'commercial';
function versionParts(value) {
  if (typeof value !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(value)) throw Error('Versão inválida.');
  return value.split('.').map(Number);
}
export function newerVersion(version, current) {
  const a = versionParts(version),
    b = versionParts(current);
  const index = a.findIndex((n, i) => n !== b[i]);
  return index >= 0 && a[index] > b[index];
}
export function releaseNames(version) {
  versionParts(version);
  return ['ArtiSys-Frota-Setup-' + version + '.exe', 'ArtiSys-Frota-Server.zip'];
}
async function digest(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.size <= 0 || info.size > 2 * 1024 ** 3) throw Error('Pacote inválido.');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return { bytes: info.size, sha256: hash.digest('hex') };
}
export async function createManagedRelease(dir, version, key) {
  const files = [];
  for (const name of releaseNames(version)) files.push({ name, ...(await digest(join(dir, name))) });
  const data = Buffer.from(JSON.stringify({ schema: 1, product, edition, version, files }));
  return { data: data.toString('base64'), signature: sign(null, data, key).toString('base64') };
}
export async function verifyManagedRelease(dir, document, publicKey, currentVersion, currentEdition = edition) {
  if (
    typeof document?.data !== 'string' ||
    document.data.length > 16384 ||
    typeof document.signature !== 'string' ||
    document.signature.length > 256
  )
    throw Error('Manifesto inválido.');
  const key = createPublicKey(publicKey);
  const bytes = Buffer.from(document.data, 'base64');
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, bytes, key, Buffer.from(document.signature, 'base64')))
    throw Error('Assinatura inválida do conjunto de atualização.');
  const m = JSON.parse(bytes.toString('utf8'));
  if (
    m.schema !== 1 ||
    m.product !== product ||
    m.edition !== currentEdition ||
    !newerVersion(m.version, currentVersion)
  )
    throw Error('Produto, edição ou versão incompatível (downgrade bloqueado).');
  const names = releaseNames(m.version);
  if (!Array.isArray(m.files) || m.files.length !== names.length) throw Error('Conjunto incompleto.');
  for (const name of names) {
    const row = m.files.find((f) => f.name === name);
    if (!row || !/^[a-f0-9]{64}$/.test(row.sha256) || !Number.isSafeInteger(row.bytes))
      throw Error('Arquivo não autorizado.');
    const actual = await digest(join(dir, name));
    if (actual.sha256 !== row.sha256 || actual.bytes !== row.bytes) throw Error('Pacote alterado: ' + name);
  }
  return { version: m.version, edition: m.edition, installer: names[0], server: names[1] };
}
export async function verifyReleaseDirectory(dir, key, currentVersion, edition) {
  return verifyManagedRelease(
    dir,
    JSON.parse(await readFile(join(dir, 'MANAGED-UPDATE.json'), 'utf8')),
    key,
    currentVersion,
    edition,
  );
}

export async function verifyDesktopArchive(path, version, edition) {
  const file = await open(path, 'r');
  try {
    const h = Buffer.alloc(16);
    if ((await file.read(h, 0, 16, 0)).bytesRead !== 16) throw Error('Arquivo ASAR incompleto.');
    const length = h.readUInt32LE(12),
      start = 8 + h.readUInt32LE(4);
    if (length < 2 || length > 16 * 1024 * 1024 || start < 16 + length) throw Error('Cabeçalho ASAR inválido.');
    const b = Buffer.alloc(length);
    if ((await file.read(b, 0, length, 16)).bytesRead !== length) throw Error('Cabeçalho incompleto.');
    const entry = JSON.parse(b.toString('utf8')).files?.['package.json'];
    const offset = Number(entry?.offset),
      size = entry?.size;
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(size) || size < 1 || size > 128 * 1024)
      throw Error('Manifesto ASAR inválido.');
    const pkg = Buffer.alloc(size);
    if ((await file.read(pkg, 0, size, start + offset)).bytesRead !== size) throw Error('Manifesto incompleto.');
    const m = JSON.parse(pkg.toString('utf8'));
    if (m.name !== '@artisys-products/frota-manutencao' || m.version !== version || m.frotaEdition !== edition)
      throw Error('Desktop incorreto.');
    return true;
  } finally {
    await file.close();
  }
}
