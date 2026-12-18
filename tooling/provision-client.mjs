import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { stageClientProfile } from '../runtime/client-provision.mjs';
const [file, target] = process.argv.slice(2);
if (!file || !target || process.argv.length !== 4)
  throw Error('Uso: node tooling/provision-client.mjs perfil.json <pasta-data-vazia>');
await stageClientProfile(resolve(target), JSON.parse(await readFile(resolve(file), 'utf8')));
console.log('Perfil preparado. A primeira abertura mantém a ativação e o cadastro do administrador obrigatórios.');
