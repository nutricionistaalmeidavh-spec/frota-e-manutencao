import test from 'node:test';
import assert from 'node:assert/strict';
import { reportFilter } from '../src/refinements.js';
import { periodBounds, inPeriod, utilization } from '../src/analytics.js';
import { createRpcBackend } from '../runtime/backend.mjs';
test('competência brasileira usa o mesmo limite no filtro e no cálculo', () => {
  const date = '2026-12-01T01:30:00Z';
  assert.equal(reportFilter({ from: '2026-11-30', to: '2026-11-30' }).date(date), true);
  assert.equal(inPeriod(date, periodBounds({ from: '2026-11-30', to: '2026-11-30' })), true);
});
test('histórico de manutenção e prévia financeira não vazam custos', async () => {
  const security = {
    permissionFor: () => 'reports:read',
    authorize: async ({ permission }) => {
      if (permission === 'finance:read') throw Error('permission denied');
      return { user: { id: 'u', roles: ['viewer'] } };
    },
  };
  const backend = createRpcBackend({ presentation: { services: { security }, action: async () => true } });
  for (const type of ['maintenance-history', 'vehicle-profit', 'cash-flow'])
    await assert.rejects(
      () => backend.action({ screenId: 'reports', action: 'preview', input: { type }, auth: {} }),
      /permission denied/,
    );
});
test('ocupação separa trabalho produtivo de manutenção sem duplicar sobreposição', () => {
  const r = utilization({
    vehicles: [{ assetId: 'V' }],
    from: '2026-01-01T00:00:00Z',
    to: '2026-01-01T10:00:00Z',
    jobs: [{ assetId: 'V', startedAt: '2026-01-01T00:00:00Z', completedAt: '2026-01-01T04:00:00Z' }],
    maintenance: [{ assetId: 'V', startedAt: '2026-01-01T03:00:00Z', completedAt: '2026-01-01T05:00:00Z' }],
  })[0];
  assert.equal(r.occupiedHours, 5);
  assert.equal(r.productiveHours, 4);
  assert.equal(r.maintenanceHours, 2);
  assert.equal(r.utilizationPercent, 40);
});

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneHost } from '../runtime/host.mjs';
import { brazilianCsv } from '../src/reporting-center.js';
import { PDFDocument } from 'pdf-lib';
import ExcelJS from 'exceljs';
test('CSV brasileiro protege fórmulas e mantém valores monetários em reais', () => {
  const csv = brazilianCsv({
    columns: ['description', 'expenseMinor'],
    rows: [{ description: '=1+1', expenseMinor: 123456 }],
  });
  assert.match(csv, /Descrição;?/);
  assert.match(csv, /'=1\+1/);
  assert.match(csv, /1234,56/);
});
test('central usa dados canônicos, exporta formatos reais, preserva arquivos e restringe acesso', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'report-center-'));
  const h = await createStandaloneHost({ dataDir: dir });
  try {
    await h.backend.bootstrap({ username: 'admin', password: 'strong-password-2026' });
    const s = await h.backend.login({ username: 'admin', password: 'strong-password-2026' }),
      auth = { sessionId: s.session.id, token: s.token };
    const call = (screenId, action, input) => h.backend.action({ screenId, action, input, auth });
    await call('fleet', 'save', { assetId: 'V', plate: 'AAA1A11' });
    await call('finance', 'addExpense', {
      id: 'E',
      assetId: 'V',
      description: 'Seguro',
      amountMinor: 123456,
      category: 'other',
      occurredAt: '2026-11-30T12:00:00Z',
    });
    const p = await call('reports', 'preview', {
      type: 'financial-detail',
      assetId: 'V',
      from: '2026-11-01',
      to: '2026-11-30',
      rows: [{ expenseMinor: 1 }],
    });
    assert.equal(p.rowCount, 1);
    assert.equal(p.totals.expenseMinor, 123456);
    const artifacts = [];
    for (const format of ['csv', 'xlsx', 'pdf']) {
      const a = await call('reports', 'emit', { type: 'financial-detail', assetId: 'V', format });
      artifacts.push(a);
      const bytes = Buffer.from(a.contentBase64, 'base64');
      if (format === 'csv') assert.match(bytes.toString('utf8'), /1234,56/);
      if (format === 'pdf') assert.ok((await PDFDocument.load(bytes)).getPageCount() > 0);
      if (format === 'xlsx') {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(bytes);
        assert.equal(wb.getWorksheet('Relatório').rowCount, 2);
      }
    }
    await call('finance', 'addExpense', {
      id: 'E2',
      assetId: 'V',
      description: 'Novo',
      amountMinor: 1000,
      category: 'other',
    });
    const again = await call('reports', 'download', { id: artifacts[0].id });
    assert.equal(again.contentBase64, artifacts[0].contentBase64);
    const fav = await call('reports', 'saveFavorite', { type: 'financial-detail', assetId: 'V', name: 'Fechamento' });
    let list = await h.backend.load({ screenId: 'reports', auth });
    assert.equal(list.favorites[0].id, fav.id);
    assert.equal(list.issued.length, 3);
    assert.equal(list.issued[0].payload.contentBase64, undefined);
    await call('reports', 'removeFavorite', { id: fav.id });
    const session = await h.backend.validate(auth),
      u = await h.persistence.getRecord('security-users:fleet-maintenance', session.user.id);
    await h.persistence.putRecord(
      'security-users:fleet-maintenance',
      u.id,
      { ...u.payload, roles: ['viewer'] },
      { expectedVersion: u.version },
    );
    list = await h.backend.load({ screenId: 'reports', auth });
    assert.equal(list.issued.length, 0);
    await assert.rejects(() => call('reports', 'download', { id: artifacts[0].id }), /Permissão/);
  } finally {
    await h.close();
    await rm(dir, { recursive: true, force: true });
  }
});
