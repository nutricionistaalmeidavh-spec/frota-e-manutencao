import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { createStandaloneHost } from '../runtime/host.mjs';
import { startService } from '../runtime/service.mjs';
import { validateDocument, matchInspection } from '../runtime/credentials.mjs';
import { exportSet } from '../runtime/backup-set.mjs';
import { watchStream } from '../runtime/gps-stream.mjs';
import { writeLocks } from '../src/write-locks.js';
import { fingerprint } from '../src/hardware.js';
import { createWatch } from '../src/watch.js';
import { createRequire } from 'node:module';

test('ExcelJS permanece na 4.4.0 com glob.sync funcional nas duas dependências', () => {
  const require = createRequire(import.meta.url);
  assert.equal(require('exceljs/package.json').version, '4.4.0');
  for (const parent of ['archiver', 'zip-stream']) {
    const lib = createRequire(require.resolve(parent));
    const glob = createRequire(lib.resolve('archiver-utils'))('glob');
    assert.deepEqual(glob.sync('*.json', { cwd: 'branding' }), ['brand.json']);
  }
});
test('laudo e licença offline vinculam instalação e finalidade e recusam firmware distinto', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const key = publicKey.export({ format: 'pem', type: 'spki' });
  const linkedAt = '2025-01-01T00:00:00Z';
  const item = {
    kind: 'inspection',
    product: 'fleet-maintenance',
    installation: 'A',
    issuer: 'QA',
    technician: 'QA',
    id: '1',
    linkedAt,
    issuedAt: linkedAt,
    expiresAt: '2099-01-01',
    model: 'FMB920',
    deviceId: 3,
    vehicleId: 'V',
    firmware: 'v1',
    imeiSha256: await fingerprint('test'),
    tests: {
      identity: true,
      stationary: true,
      ignition: true,
      wiring: true,
      response: true,
      powerLoss: true,
      signalLoss: true,
      manualRelease: true,
    },
  };
  function issue(payload) {
    const data = Buffer.from(JSON.stringify(payload));
    return { data: data.toString('base64'), signature: sign(null, data, privateKey).toString('base64') };
  }
  const doc = issue(item);
  const link = {
    assetId: 'V',
    linkedAt,
    deviceId: 3,
    active: true,
    identity: item.imeiSha256,
    hardware: { manufacturer: 'Teltonika', model: 'FMB920', protocol: 'teltonika' },
  };
  const device = { id: 3, uniqueId: 'test', attributes: { firmware: 'v1' } };
  await matchInspection(validateDocument(doc, 'inspection', key, 'A'), link, device);
  device.attributes.firmware = 'v2';
  await assert.rejects(matchInspection(item, link, device), /firmware/);
  assert.throws(() => validateDocument(doc, 'license', key, 'A'));
  assert.throws(() => validateDocument(doc, 'inspection', key, 'B'));
  assert.throws(() => validateDocument({ ...doc, data: 'AAAA' }, 'inspection', key, 'A'));
  assert.throws(() => validateDocument(doc, 'inspection', key, 'A', Date.parse('2100-01-01')));
  assert.equal(validateDocument(issue({ ...item, kind: 'license', holder: 'QA' }), 'license', key, 'A').holder, 'QA');
});
test('processo independente mantém banco exclusivo e serve HTTPS sem Electron', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'svc-'));
  const h = await createStandaloneHost({ dataDir: dir });
  await h.backend.bootstrap({ username: 'admin', password: 'test-only-123' });
  await h.close();
  const service = await startService({ dataDir: dir, port: 0, getConfig: async () => ({}), notify: () => {} });
  t.after(async () => {
    await service.close();
    await rm(dir, { recursive: true, force: true });
  });
  assert.match(service.status.url, /^https:\/\/127\.0\.0\.1:/);
  assert.match(service.newCode(), /^\d{8}$/);
  await assert.rejects(createStandaloneHost({ dataDir: dir }), /uso/);
  await wait(150);
});
test('WebSocket reconecta e acorda consumidor sem enviar token no socket', async () => {
  let n = 0,
    wakes = 0;
  const stop = watchStream(
    async () => ({ token: 'test' }),
    () => wakes++,
    {
      fetchImpl: async () =>
        Response.json(
          { administrator: false, limitCommands: true },
          { headers: { 'Set-Cookie': 'JSESSIONID=mock; HttpOnly' } },
        ),
      open: async (url, options) => {
        assert.equal(url, 'ws://127.0.0.1:8082/api/socket');
        assert.equal(options.headers.Cookie, 'JSESSIONID=mock');
        const socket = new EventEmitter();
        socket.terminate = () => socket.emit('close');
        setTimeout(() => {
          socket.emit('open');
          if (++n === 1) socket.terminate();
        }, 1);
        return socket;
      },
    },
  );
  try {
    for (let i = 0; i < 60 && wakes < 2; i++) await wait(50);
    assert.ok(wakes >= 2);
  } finally {
    stop();
  }
});
test('queda de comunicação persiste após reinício e reconhecimento não duplica eventos', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'replay-'));
  const h = await createStandaloneHost({ dataDir: dir });
  t.after(async () => {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  });
  const assetId = 'V',
    linkedAt = new Date(Date.now() - 300000).toISOString();
  const device = { deviceId: 12, assetId, linkedAt, guardedAt: linkedAt, active: true };
  await h.persistence.putRecord('tracking.links', 'V', device);
  const { presentation: p } = h;
  const first = await p.load('tracking');
  assert.match(first.rows[0].payload.alert, /Perda/);
  const id = first.alertHistory[0].id;
  await p.action('tracking', 'acknowledge', { id, assetId }, { actor: { roles: ['admin'], username: 'QA' } });
  const row = { payload: { ...device, alert: 'Perda de sinal sob vigilância', lossAt: first.rows[0].payload.lossAt } };
  for (let i = 0; i < 2; i++) {
    const stream = createWatch(h.persistence, {
      watchEvents: async () => [
        {
          id: 22,
          type: 'alarm',
          deviceId: 12,
          eventTime: new Date().toISOString(),
          attributes: { alarm: 'tow,powerCut' },
        },
      ],
    });
    await stream.sync([row], true);
    const history = await stream.list();
    assert.equal(history.length, 2);
    assert.equal(history.find((x) => x.id === id).ack.by, 'QA');
  }
});
test('espera de aprovação não bloqueia outro veículo e restauração aguarda gravações', async () => {
  const run = writeLocks(),
    events = [];
  let unlock;
  const slow = run(
    ['A'],
    () =>
      new Promise((resolve) => {
        unlock = resolve;
      }),
  );
  await run(['B'], async () => events.push('B'));
  const queued = run(['A'], async () => events.push('A'));
  const restore = run([], async () => events.push('restore'));
  assert.deepEqual(events, ['B']);
  unlock();
  await Promise.all([slow, queued, restore]);
  assert.deepEqual(events, ['B', 'A', 'restore']);
});
test('manifesto de recuperação confere SQLite, diário e dump e rejeita adulteração', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'set-')),
    backupDir = join(dir, 'backups');
  const h = await createStandaloneHost({ dataDir: dir });
  t.after(async () => {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  });
  await h.recovery.createBackup({ id: 'qa' });
  const path = join(backupDir, 'tracking-20261217-030000.dump');
  await writeFile(path, 'test');
  await writeFile(path + '.sha256', createHash('sha256').update('test').digest('hex'));
  const result = await exportSet(backupDir, backupDir, 'qa');
  assert.equal(result.includesGps, true);
  assert.equal(result.files.length, 3);
  await writeFile(path, 'corrupt');
  await assert.rejects(exportSet(backupDir, backupDir, 'qa'), /Checksum/);
});
