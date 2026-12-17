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
export async function exportSet(dir, external, id) {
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
  const gps = (await readdir(external))
    .filter((f) => /^tracking-\d{8}-\d{6}\.dump$/.test(f))
    .sort()
    .pop();
  if (gps) {
    const dump = await check(external, gps);
    if (Math.abs(Date.parse(dump.at) - Date.parse(files[0].at)) < 86400000) files.push(dump);
  }
  const manifest = { id, files, includesGps: files.length === 3 };
  const path = join(external, id + '.json');
  await writeFile(path + '.tmp', JSON.stringify(manifest, null, 2), { mode: 0o600 });
  await rename(path + '.tmp', path);
  return manifest;
}
