import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { createStandaloneHost } from '../runtime/host.mjs';
import { startService } from '../runtime/service.mjs';
import { connectLocalService } from '../runtime/local-rpc.mjs';

test('desktop usa o backend permanente e mantém RBAC, sem segundo SQLite', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'service-rpc-'));
  let service;
  try {
    const host = await createStandaloneHost({ dataDir: dir });
    await host.backend.bootstrap({ username: 'admin', password: 'admin-12345' });
    await host.close();
    service = await startService({
      dataDir: dir,
      port: 0,
      autoMobile: false,
      localRpc: true,
      notify: () => {},
      getConfig: async () => ({}),
    });
    const client = await connectLocalService(dir, { required: false });
    const login = await client.backend.login({ username: 'admin', password: 'admin-12345' });
    const auth = { sessionId: login.session.id, token: login.token };
    await client.backend.action({
      screenId: 'fleet',
      action: 'save',
      input: { assetId: 'V', plate: 'ABC1D23', odometer: 10 },
      auth,
    });
    assert.equal((await client.backend.load({ screenId: 'fleet', auth })).rows[0].payload.odometer, 10);
    await client.backend.action({
      screenId: 'settings',
      action: 'account',
      input: { op: 'create', username: 'operator', role: 'operator', password: 'operator-123' },
      auth,
    });
    const op = await client.backend.login({ username: 'operator', password: 'operator-123' });
    await assert.rejects(
      client.control('mobile.start', { auth: { sessionId: op.session.id, token: op.token } }),
      /administrador/i,
    );
    const m = await client.control('mobile.start', { auth });
    assert.equal(m.enabled, true);
    await assert.rejects(createStandaloneHost({ dataDir: dir }), /uso/);
    const endpoint = JSON.parse(await readFile(join(dir, 'service-endpoint.json'), 'utf8'));
    const status = await new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: endpoint.port, path: '/rpc', method: 'POST' }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end('{}');
    });
    assert.equal(status, 401);
    await client.control('mobile.stop', { auth });
    assert.equal((await client.control('mobile.status', { auth })).enabled, false);
    await assert.rejects(connectLocalService(dir, { required: true }), /edição/i);
  } finally {
    await service?.close();
    await rm(dir, { recursive: true, force: true });
  }
});
test('marcador de serviço não permite retorno silencioso ao modo local', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'service-marker-'));
  try {
    assert.equal(await connectLocalService(dir, { required: false }), null);
    await writeFile(join(dir, 'service-managed.json'), '{}');
    await assert.rejects(connectLocalService(dir, { required: false }), /serviço/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
