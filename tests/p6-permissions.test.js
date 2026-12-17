import test from 'node:test';
import assert from 'node:assert/strict';
import { createRpcBackend } from '../runtime/backend.mjs';
import { createProductDocumentService } from '../shared/core.mjs';
import { companyIdentity, reportFilter } from '../src/refinements.js';
test('financial import and reports require permission independently of the generic screen', async () => {
  let writes = 0;
  const security = {
    permissionFor: () => 'fleet:write',
    authorize: async ({ permission }) => {
      if (permission.startsWith('finance:')) throw Error('permission denied');
      return { user: { roles: ['operator'] } };
    },
  };
  const presentation = {
    services: { security },
    action: async () => {
      writes++;
      return true;
    },
    load: async () => ({ cards: { commercialRevenueMinor: 10, vehicles: 2 }, operational: { fuelCostMinor: 5 } }),
  };
  const backend = createRpcBackend({ presentation }),
    auth = { sessionId: 's', token: 't' };
  await assert.rejects(
    () => backend.action({ screenId: 'fleet-import', action: 'preview', input: { kind: 'expenses' }, auth }),
    /permission denied/,
  );
  await assert.rejects(
    () => backend.action({ screenId: 'fleet-import', action: 'apply', input: { kind: 'expenses' }, auth }),
    /permission denied/,
  );
  await assert.rejects(
    () => backend.action({ screenId: 'reports', action: 'csv', input: { type: 'vehicle-profit' }, auth }),
    /permission denied/,
  );
  assert.equal(writes, 0);
  await backend.action({ screenId: 'fleet-import', action: 'preview', input: { kind: 'fleet' }, auth });
  assert.equal(writes, 1);
  const d = await backend.load({ screenId: 'overview', auth });
  assert.equal(d.cards.vehicles, 2);
  assert.equal(d.cards.commercialRevenueMinor, undefined);
  assert.equal(d.operational.fuelCostMinor, undefined);
});
test('CSV protects strings against spreadsheet formulas and preserves numeric negatives', () => {
  const svc = createProductDocumentService({ definitions: { x: { title: 'x', columns: ['name', 'amount'] } } });
  assert.equal(svc.buildCsv('x', [{ name: '=1+1', amount: -200 }]).content, "name,amount\n'=1+1,-200");
});
test('invalid date ranges and unsafe logos are rejected', () => {
  assert.throws(() => reportFilter({ from: '2026-12-01', to: '2026-11-30' }), /posterior/);
  assert.throws(() => companyIdentity({ name: 'Empresa', logo: 'data:text/html;base64,AAAA' }), /Logo inválido/);
});
