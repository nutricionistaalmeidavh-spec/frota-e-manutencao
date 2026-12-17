import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
test('autoria transacional inclui perfil e origem e conserva metadados após exclusão definitiva', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'frota-audit-write-'));
  let h;
  try {
    h = await createStandaloneHost({ dataDir: dir });
    await h.backend.bootstrap({ username: 'admin', password: 'admin-12345' });
    const r = await h.backend.login({ username: 'admin', password: 'admin-12345' }, 'mobile:test');
    const auth = { sessionId: r.session.id, token: r.token };
    await h.backend.action(
      { screenId: 'fleet', action: 'save', input: { assetId: 'V', plate: 'ABC1D23' }, auth },
      'mobile:test',
    );
    const [history] = await h.persistence.recordHistory('fleet.vehicles', 'V');
    assert.deepEqual(history.actor.roles, ['admin']);
    assert.equal(history.actor.origin, 'mobile:test');
    await h.backend.action(
      { screenId: 'fleet', action: 'purge', input: { id: 'V', confirmation: 'V', expectedVersion: 1 }, auth },
      'desktop',
    );
    assert.equal((await h.persistence.recordHistory('fleet.vehicles', 'V')).length, 0);
    const result = await h.persistence.auditRecords({ collection: 'fleet.vehicles' });
    assert.deepEqual(
      result.rows.map((x) => x.operation),
      ['purge', 'create'],
    );
    assert.ok(result.rows.every((x) => x.actor.username === 'admin' && !Object.hasOwn(x, 'payload')));
    const sessionAudit = await h.persistence.auditRecords({ collection: 'security-sessions:fleet-maintenance' });
    assert.equal(sessionAudit.rows[0].actor.username, 'admin');
    assert.equal(sessionAudit.rows[0].actor.origin, 'mobile:test');
  } finally {
    await h?.close();
    await rm(dir, { recursive: true, force: true });
  }
});
