import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm, writeFile, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import {
  createManagedRelease,
  verifyManagedRelease,
  verifyDesktopArchive,
  releaseNames,
} from '../runtime/managed-release.mjs';
import { stageClientProfile } from '../runtime/client-provision.mjs';
import { createStandaloneHost } from '../runtime/host.mjs';
import { startService } from '../runtime/service.mjs';
import { connectLocalService } from '../runtime/local-rpc.mjs';
import { vpnPlan, peerConfiguration } from '../runtime/vpn-plan.mjs';
import { evaluateSoak } from '../tooling/soak-result.mjs';

const temporary = async (fn) => {
  const dir = await mkdtemp(join(tmpdir(), 'frota-automation-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

test('P10 exige assinatura, par exato, edição e upgrade', () =>
  temporary(async (dir) => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const pem = publicKey.export({ type: 'spki', format: 'pem' });
    const names = releaseNames('1.1.0');
    for (const name of names) await writeFile(join(dir, name), name);
    const manifest = await createManagedRelease(dir, '1.1.0', privateKey);
    assert.equal((await verifyManagedRelease(dir, manifest, pem, '1.0.9')).version, '1.1.0');
    await assert.rejects(verifyManagedRelease(dir, manifest, pem, '1.1.0'), /downgrade/);
    await assert.rejects(verifyManagedRelease(dir, manifest, pem, '1.0.9', 'free'), /edição/);
    await assert.rejects(verifyManagedRelease(dir, { ...manifest, signature: 'AAAA' }, pem, '1.0.9'), /Assinatura/);
    await writeFile(join(dir, names[1]), 'tampered');
    await assert.rejects(verifyManagedRelease(dir, manifest, pem, '1.0.9'), /alterado/);
  }));
test('P10 verifica arquivo ASAR do desktop real', () =>
  temporary(async (dir) => {
    const asar = createRequire(import.meta.url)('@electron/asar');
    const src = join(dir, 'src');
    await mkdir(src);
    await writeFile(
      join(src, 'package.json'),
      JSON.stringify({ name: '@artisys-products/frota-manutencao', version: '1.1.0', frotaEdition: 'commercial' }),
    );
    const archive = join(dir, 'app.asar');
    await asar.createPackage(src, archive);
    assert.equal(await verifyDesktopArchive(archive, '1.1.0', 'commercial'), true);
    await assert.rejects(verifyDesktopArchive(archive, '1.1.1', 'commercial'), /incorreto/);
  }));
test('P10 em manutenção não inicia acesso normal nem modifica o banco', () =>
  temporary(async (dir) => {
    const h = await createStandaloneHost({ dataDir: dir });
    await h.close();
    const db = join(dir, 'artisys-frota-manutencao.sqlite');
    const before = await readFile(db);
    await writeFile(join(dir, 'update-maintenance.json'), '{}');
    const service = await startService({ dataDir: dir, localRpc: true, version: '1.1.0', required: false });
    try {
      const endpoint = JSON.parse(await readFile(join(dir, 'service-endpoint.json'), 'utf8'));
      const call = async (method) =>
        fetch('http://127.0.0.1:' + endpoint.port + '/rpc', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + endpoint.token, 'content-type': 'application/json' },
          body: JSON.stringify({ method }),
        });
      assert.equal((await (await call('ping')).json()).result.maintenance, true);
      assert.equal((await call('bootstrap')).status, 400);
      await assert.rejects(connectLocalService(dir), /Atualização/);
      assert.deepEqual(await readFile(db), before);
    } finally {
      await service.close();
    }
  }));
test('P12 VPN somente peer privado, sem rota global nem chaves privadas provisionadas para o cliente', () => {
  const k = Buffer.alloc(32, 1).toString('base64');
  const p = {
    address: '10.50.0.1',
    peer: '10.50.0.2',
    endpoint: 'vpn.example.com',
    peerPublicKey: k,
    listenPort: 51820,
  };
  assert.equal(vpnPlan(p).peer, p.peer);
  const conf = peerConfiguration(p, k);
  assert.match(conf, /AllowedIPs = 10\.50\.0\.1\/32/);
  assert.doesNotMatch(conf, /0\.0\.0\.0\/0/);
  for (const bad of [
    { peer: '10.50.0.5' },
    { peer: '8.8.8.8' },
    { endpoint: 'a.com\n[Peer]' },
    { peerPublicKey: 'bad' },
    { listenPort: 5023 },
  ])
    assert.throws(() => vpnPlan({ ...p, ...bad }));
});
test('P16 perfil inicial preserva licença, autenticação e identidade existente', () =>
  temporary(async (dir) => {
    const p = { schema: 1, product: 'fleet-maintenance', company: { name: 'Cliente Teste' } };
    await assert.rejects(stageClientProfile(dir, { ...p, license: 'fake' }), /não permitidos/);
    await stageClientProfile(dir, p);
    let h = await createStandaloneHost({ dataDir: dir });
    try {
      assert.equal((await h.backend.describe()).clientBrand, undefined);
      assert.equal((await h.backend.authState()).hasUsers, false);
      await h.backend.bootstrap({ username: 'admin', password: 'admin-12345' });
      const s = await h.backend.login({ username: 'admin', password: 'admin-12345' });
      const auth = { sessionId: s.session.id, token: s.token };
      assert.equal((await h.backend.describe({ auth })).clientBrand.name, 'Cliente Teste');
    } finally {
      await h.close();
    }
    await assert.rejects(stageClientProfile(dir, p), /vazia/);
    h = await createStandaloneHost({ dataDir: dir });
    try {
      assert.equal((await h.backend.authState()).hasUsers, true);
    } finally {
      await h.close();
    }
  }));
test('P16 não certifica benchmark sem duração, carga e métricas completas', () => {
  const params = { minutes: 4320, devices: 1000, intervalSeconds: 30 };
  const summary = {
    ...params,
    elapsedMs: 259200000,
    positioned: 1000,
    generated: { sent: 8640000, failed: 0 },
    trackingLoadMs: { p95: 500 },
    overviewLoadMs: { p95: 100 },
    positionAgeSeconds: { p95: 35 },
    errors: [],
    peakRssMb: 400,
  };
  assert.equal(evaluateSoak(summary, params).passed, true);
  assert.equal(evaluateSoak({ ...summary, elapsedMs: 1000 }, params).passed, false);
  assert.equal(evaluateSoak({ ...summary, positioned: 999 }, params).passed, false);
  assert.equal(evaluateSoak({ ...summary, peakRssMb: 3000 }, params).passed, false);
});

test('benchmark distingue falhas do supervisor de alertas normais', async () => {
  const { supervise } = await import('../runtime/supervisor.mjs');
  await temporary(async (dir) => {
    const host = await createStandaloneHost({ dataDir: dir });
    const notices = [],
      failures = [];
    const mock = {
      ...host,
      presentation: {
        load: async () => ({
          alertHistory: [{ id: 'A', assetId: 'V', alert: 'Movimento', at: new Date().toISOString() }],
          status: { configured: true, online: true },
        }),
      },
    };
    const stop = supervise(mock, join(dir, 'backups'), (msg) => notices.push(msg), null, {
      onError: (msg) => failures.push(msg),
    });
    try {
      for (let i = 0; i < 100 && !stop.status().lastBackup && !stop.status().backupError; i++)
        await new Promise((r) => setTimeout(r, 10));
      assert.deepEqual(notices, ['V · Movimento']);
      assert.deepEqual(failures, []);
      assert.ok(stop.status().lastBackup);
    } finally {
      stop();
      await host.close();
    }
  });
});
