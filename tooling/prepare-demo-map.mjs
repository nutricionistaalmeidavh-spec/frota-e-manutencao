import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync, renameSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
const [source, target = 'demo-artifacts/ribeirao-preto.pmtiles'] = process.argv.slice(2);
if (!source) throw Error('Uso: node tooling/prepare-demo-map.mjs <arquivo PMTiles ou URL oficial escolhida> [destino]');
if (/^https?:/i.test(source) && !/^https:\/\/build\.protomaps\.com\/[0-9]{8}\.pmtiles$/.test(source))
  throw Error('Use um arquivo local ou uma URL HTTPS oficial de build Protomaps.');
const output = resolve(target),
  tmp = output + '.partial';
if (existsSync(output) || existsSync(tmp)) throw Error('Destino já existe; preserve o mapa anterior.');
mkdirSync(dirname(output), { recursive: true });
try {
  execFileSync('pmtiles', ['extract', source, tmp, '--bbox=-47.89,-21.26,-47.73,-21.10', '--maxzoom=15'], {
    stdio: 'inherit',
  });
  execFileSync('pmtiles', ['verify', tmp], { stdio: 'inherit' });
  renameSync(tmp, output);
  console.log('Mapa local pronto: ' + output + ' · © OpenStreetMap contributors / Protomaps (ODbL)');
} finally {
  rmSync(tmp, { force: true });
}
