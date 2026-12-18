// A disposable local Docker stack, never an existing Traccar installation.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createConnection } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { evaluateSoak } from './soak-result.mjs';

const option = (key, fallback) => {
  const i = process.argv.indexOf('--' + key);
  return i < 0 ? fallback : Number(process.argv[i + 1]);
};
const minutes = option('minutes', 4320),
  devices = option('devices', 1000),
  intervalSeconds = option('interval', 30);
if (
  !process.argv.includes('--confirm-disposable') ||
  !Number.isFinite(minutes) ||
  minutes <= 0 ||
  minutes > 4320 ||
  !Number.isInteger(devices) ||
  devices < 2 ||
  devices > 10000 ||
  !Number.isInteger(intervalSeconds) ||
  intervalSeconds < 1 ||
  intervalSeconds > 3600
)
  throw Error('Confirme o laboratório descartável e parâmetros válidos.');
const project = 'frota-soak-' + randomUUID().slice(0, 8),
  out = resolve('qa-artifacts', project);
const compose = ['compose', '-p', project, '-f', 'qa/tracking-compose.yml', '-f', 'qa/tracking-soak.compose.yml'];
const base = 'http://127.0.0.1:8082/api';
let activeChild,
  cancelled = false;
function cancel() {
  if (cancelled) return;
  cancelled = true;
  activeChild?.kill('SIGTERM');
}
process.on('SIGINT', cancel);
process.on('SIGTERM', cancel);
function checkCancelled() {
  if (cancelled) throw Error('Laboratório cancelado pelo operador.');
}
function run(command, args, env = process.env, capture = false) {
  return new Promise((res, rej) => {
    const child = spawn(command, args, { env, stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit' });
    activeChild = child;
    let result = '';
    if (capture)
      child.stdout.on('data', (d) => {
        result += d;
        if (result.length > 4 * 1024 * 1024) child.kill();
      });
    child.once('error', rej);
    child.once('exit', (code) => {
      activeChild = null;
      code === 0 ? res(result) : rej(Error(command + ' saiu com código ' + code));
    });
  });
}
async function occupied(port) {
  return new Promise((res) => {
    const s = createConnection({ port, host: '127.0.0.1' });
    s.once('connect', () => {
      s.destroy();
      res(true);
    });
    s.once('error', () => res(false));
    s.setTimeout(2000, () => {
      s.destroy();
      res(true);
    });
  });
}
async function token() {
  let ready = false;
  for (let i = 0; i < 90; i++) {
    checkCancelled();
    try {
      if ((await fetch(base + '/server', { signal: AbortSignal.timeout(2000) })).ok) {
        ready = true;
        break;
      }
    } catch {}
    await wait(1000);
  }
  if (!ready) throw Error('Traccar descartável indisponível.');
  const email = 'soak-' + randomUUID() + '@example.invalid',
    password = randomUUID() + randomUUID();
  const user = await fetch(base + '/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Laboratório descartável', email, password }),
    signal: AbortSignal.timeout(5000),
  });
  if (!user.ok) throw Error('Não foi possível criar conta de laboratório.');
  const session = await fetch(base + '/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, password }),
    signal: AbortSignal.timeout(5000),
  });
  if (!session.ok) throw Error('Não foi possível iniciar sessão.');
  const result = await fetch(base + '/session/token', {
    method: 'POST',
    headers: {
      Cookie: session.headers
        .getSetCookie()
        .map((x) => x.split(';')[0])
        .join('; '),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ expiration: new Date(Date.now() + 5 * 86400000).toISOString() }),
    signal: AbortSignal.timeout(5000),
  });
  if (!result.ok) throw Error('Não foi possível criar token de laboratório.');
  return result.text();
}
for (const port of [8082, 5055, 5027])
  if (await occupied(port)) throw Error('Porta ' + port + ' ocupada; não utilize uma instalação real.');
await mkdir(out, { recursive: true });
let started = false;
try {
  checkCancelled();
  started = true;
  await run('docker', [...compose, 'up', '-d']);
  const secret = await token();
  checkCancelled();
  const raw = await run(
    process.execPath,
    [
      'tooling/bench-tracking.mjs',
      '--minutes',
      String(minutes),
      '--devices',
      String(devices),
      '--interval',
      String(intervalSeconds),
      '--report',
      join(out, 'samples.jsonl'),
    ],
    { ...process.env, GPS_TEST_TOKEN: secret, FROTA_SOAK_DISPOSABLE: 'confirmed' },
    true,
  );
  const result = JSON.parse(raw);
  const verdict = evaluateSoak(result, { minutes, devices, intervalSeconds });
  await writeFile(join(out, 'result.json'), JSON.stringify({ project, result, verdict }, null, 2));
  console.log(
    JSON.stringify({ ...verdict, positioned: result.positioned, generated: result.generated, errors: result.errors }),
  );
  if (!verdict.passed) process.exitCode = 1;
} catch (e) {
  await writeFile(join(out, 'failure.json'), JSON.stringify({ project, error: e.message }, null, 2));
  throw e;
} finally {
  if (started) await run('docker', [...compose, 'down', '-v', '--remove-orphans']);
  process.off('SIGINT', cancel);
  process.off('SIGTERM', cancel);
}
