import { readdir, readFile } from 'node:fs/promises';
import { extname, resolve, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(fileURLToPath(new URL('..', import.meta.url))),
  files = [];
async function walk(d) {
  try {
    for (const e of await readdir(d, { withFileTypes: true })) {
      if (['node_modules', 'dist', 'release', 'qa-artifacts'].includes(e.name)) continue;
      const p = resolve(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (['.js', '.mjs', '.cjs', '.jsx'].includes(extname(p))) files.push(p);
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}
for (const n of ['src', 'shared', 'runtime', 'electron', 'web', 'tests']) await walk(resolve(root, n));
const bad = [];
for (const f of files) {
  const s = await readFile(f, 'utf8');
  if (s.includes('SistemasNichadosAgroFrota')) bad.push(relative(root, f));
  for (const m of s.matchAll(/(?:from\s*|import\s*\()(['"])([^'"]+)\1/g))
    if (m[2].startsWith('.') && relative(root, resolve(dirname(f), m[2])).startsWith('..'))
      bad.push(`${relative(root, f)} -> ${m[2]}`);
}
if (bad.length) {
  console.error(bad.join('\n'));
  process.exitCode = 1;
} else console.log(`Standalone import check: OK (${files.length})`);
