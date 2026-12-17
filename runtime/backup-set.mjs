import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, writeFile, copyFile, stat, rename } from 'node:fs/promises';
import { join } from 'node:path';

async function check(dir, name) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(join(dir, name))) digest.update(chunk);
  const sha256 = digest.digest('hex');
  if (sha256 !== (await readFile(join(dir, name + '.sha256'), 'utf8')).trim())
    throw Error('Checksum inválido em ' + name);
  return { name, sha256, at: (await stat(join(dir, name))).mtime.toISOString() };
}
export async function validateLocalSet(dir, id) {
  return Promise.all(['.sqlite', '.journal'].map((suffix) => check(dir, id + suffix)));
}
export async function exportSet(dir, external, id, { gpsFile, coordinated = false } = {}) {
  const files = [];
  for (const suffix of ['.sqlite', '.journal']) {
    const name = id + suffix;
    const original = await check(dir, name);
    if (dir !== external) {
      const target = join(external, name);
      if ((await check(external, name).catch(() => null))?.sha256 !== original.sha256) {
        await copyFile(join(dir, name), target);
        await copyFile(join(dir, name + '.sha256'), target + '.sha256');
        if ((await check(external, name)).sha256 !== original.sha256) throw Error('Cópia inválida');
      }
    }
    files.push(original);
  }
  if (gpsFile) {
    if (gpsFile !== id + '-gps.dump') throw Error('Nome de dump inválido');
    const original = await check(dir, gpsFile);
    if (dir !== external) {
      await copyFile(join(dir, gpsFile), join(external, gpsFile));
      await copyFile(join(dir, gpsFile + '.sha256'), join(external, gpsFile + '.sha256'));
      if ((await check(external, gpsFile)).sha256 !== original.sha256) throw Error('Cópia GPS inválida');
    }
    files.push(original);
  }
  // Legacy manual exports can still describe a separate GPS dump, explicitly never coordinated.
  if (!coordinated && !gpsFile) {
    const legacy = (await readdir(external))
      .filter((n) => /^tracking-\d{8}-\d{6}\.dump$/.test(n))
      .sort()
      .pop();
    if (legacy) {
      const dump = await check(external, legacy);
      if (Math.abs(Date.parse(dump.at) - Date.parse(files[0].at)) < 86400000) files.push(dump);
    }
  }
  const manifest = { id, files, includesGps: files.length === 3, coordinated: coordinated && files.length === 3 };
  const path = join(external, id + '.json');
  await writeFile(path + '.tmp', JSON.stringify(manifest, null, 2), { mode: 0o600 });
  await rename(path + '.tmp', path);
  return manifest;
}

export async function validateRecoveryManifest(dir, id) {
  if (!/^daily-\d{4}-\d{2}-\d{2}$/.test(id)) throw Error('Identificador inválido');
  const manifest = JSON.parse(await readFile(join(dir, id + '.json'), 'utf8'));
  const expected = [id + '.sqlite', id + '.journal', ...(manifest.includesGps ? [id + '-gps.dump'] : [])];
  if (
    manifest.id !== id ||
    !Array.isArray(manifest.files) ||
    manifest.files.length !== expected.length ||
    new Set(manifest.files.map((f) => f.name)).size !== expected.length ||
    !expected.every((n) => manifest.files.some((f) => f.name === n))
  )
    throw Error('Manifesto de recuperação inválido');
  for (const f of manifest.files)
    if ((await check(dir, f.name)).sha256 !== f.sha256) throw Error('Manifesto/checksum divergente');
  if (manifest.includesGps && !manifest.coordinated) throw Error('Par GPS não coordenado');
  return manifest;
}
