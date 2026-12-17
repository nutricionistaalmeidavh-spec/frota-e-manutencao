import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commercialLicense, licensedBackend } from '../runtime/commercial-license.mjs';

const input = { email: 'QA@example.invalid', code: '012345' };
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'frota-license-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const state = {
    time: Date.now(),
    requests: [],
    data: { product: 'FROTA', accountEmail: 'qa@example.invalid', licenseId: 'L', expiresAt: null, active: true },
  };
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(s).reverse(),
    decryptString: (b) => b.reverse().toString(),
  };
  state.open = () =>
    commercialLicense({
      root,
      storage,
      required: true,
      now: () => state.time,
      fetchImpl: async (url, options) => {
        state.requests.push({ url, options });
        if (state.offline || (state.statusOffline && new URL(url).pathname === '/v1/license/status'))
          throw Error('offline');
        return Response.json(
          new URL(url).pathname === '/v1/license/status' && state.statusData ? state.statusData : state.data,
          { status: state.status || 200 },
        );
      },
    });
  state.file = join(root, 'frota-activation.bin');
  return state;
}
test('edição livre não acessa a Central', async () => {
  const license = commercialLicense();
  assert.equal((await license.status()).active, true);
  await assert.rejects(license.activate(input));
});
test('FROTA bloqueia desktop e celular até ativação e após suspensão, preservando logout', async (t) => {
  const s = await fixture(t),
    license = s.open();
  const backend = licensedBackend({ bootstrap: () => 1, action: () => 2, logout: () => 3 }, license);
  await assert.rejects(backend.bootstrap(), /Ative/);
  await assert.rejects(backend.action(), /Ative/);
  assert.equal(s.requests.length, 0);
  await license.activate(input);
  const { url, options } = s.requests[0];
  assert.equal(url, 'https://pdv-artisys.sistema-artisys.workers.dev/v1/activation/verify');
  const body = JSON.parse(options.body);
  assert.match(body.installationId, /^frota-/);
  assert.deepEqual(body, {
    product: 'FROTA',
    email: 'qa@example.invalid',
    code: '012345',
    installationId: body.installationId,
  });
  assert.equal((await readFile(s.file)).includes('012345'), false);
  assert.equal(await backend.bootstrap(), 1);
  assert.equal(await backend.action(), 2);
  s.data.active = false;
  s.time += 900001;
  await assert.rejects(backend.action(), /Ative/);
  const query = new URL(s.requests[1].url);
  assert.equal(query.pathname, '/v1/license/status');
  assert.equal(query.searchParams.get('product'), 'FROTA');
  assert.equal(query.searchParams.get('installationId'), body.installationId);
  assert.equal(await backend.logout(), 3);
  s.offline = true;
  assert.equal((await s.open().status()).active, false);
});
test('ativação exige rede, produto e titular válidos, código preserva zeros iniciais', async (t) => {
  const s = await fixture(t),
    license = s.open();
  await assert.rejects(license.activate({ ...input, code: '12345' }));
  s.offline = true;
  await assert.rejects(license.activate(input));
  s.offline = false;
  for (const patch of [
    { product: 'PDV' },
    { accountEmail: 'outro@example.invalid' },
    { expiresAt: '2001-01-01' },
    { active: false },
  ]) {
    const old = s.data;
    s.data = { ...old, ...patch };
    await assert.rejects(license.activate(input));
    s.data = old;
  }
  assert.equal((await license.status()).active, false);
  await license.activate(input);
  await writeFile(s.file, 'corrompido');
  assert.equal((await s.open().status()).active, false);
});
test('abertura consulta status, 503 permite offline somente até o vencimento', async (t) => {
  const s = await fixture(t);
  s.data.expiresAt = new Date(s.time + 30000).toISOString();
  await s.open().activate(input);
  s.status = 503;
  const next = s.open();
  assert.deepEqual(await next.status(), { active: true, required: true, offline: true, expiresAt: s.data.expiresAt });
  s.time += 30001;
  assert.equal((await next.status()).active, false);
  assert.equal(s.requests.length, 2);
});

test('contrato real da Central FROTA: confirmação por status após consumir o código', async (t) => {
  const s = await fixture(t);
  delete s.data.active;
  s.data.activatedAt = new Date(s.time).toISOString();
  s.statusData = { active: true, product: 'FROTA', expiresAt: null };
  const license = s.open();
  assert.equal((await license.activate(input)).active, true);
  assert.equal(new URL(s.requests[1].url).pathname, '/v1/license/status');
});
test('recibo sem active não libera o núcleo antes da confirmação', async (t) => {
  const s = await fixture(t);
  delete s.data.active;
  s.data.activatedAt = new Date(s.time).toISOString();
  s.statusData = { active: false, product: 'FROTA', expiresAt: null };
  const license = s.open();
  await assert.rejects(license.activate(input), /Licença inválida/);
  assert.equal((await license.status()).active, false);
});

test('recibo pendente permite recuperar confirmação após perda de rede sem reutilizar o código', async (t) => {
  const s = await fixture(t);
  delete s.data.active;
  s.data.activatedAt = new Date(s.time).toISOString();
  s.statusOffline = true;
  const license = s.open();
  await assert.rejects(license.activate(input), /Código aceito/);
  assert.equal((await license.status()).active, false);
  s.statusOffline = false;
  s.statusData = { active: true, product: 'FROTA', expiresAt: null };
  assert.equal((await s.open().status()).active, true);
  assert.equal(s.requests.filter((r) => r.options.method === 'POST').length, 1);
});
