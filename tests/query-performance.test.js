import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createStandaloneHost } from '../runtime/host.mjs';
import { openProductPersistence } from '../shared/persistence-node.mjs';
import { createQueries } from '../shared/query.mjs';
import { createFleetMaintenancePresentation } from '../src/presentation.js';
import { inPeriod, periodBounds } from '../src/analytics.js';
import { createWatch } from '../src/watch.js';

// Coleções que crescem com o uso: nenhuma tela de acompanhamento pode lê-las inteiras.
const GROWING = [
  'fleet.fuelings',
  'maintenance.work-orders',
  'commercial.service-orders',
  'freight.orders',
  'fleet-maintenance.finance',
  'fleet-maintenance.checklists',
  'finance.payments',
  'tracking.alerts',
  'security-audit',
];
async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(), 'frota-p15-'));
  const cleanups = [];
  // node:test runs after hooks in registration order; close handles before removing files on Windows.
  t.after(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, defer: (cleanup) => cleanups.push(cleanup) };
}
async function database(t) {
  const { dir, defer } = await temporary(t);
  const dbPath = join(dir, 'db.sqlite');
  const db = await openProductPersistence({ dbPath, productId: 'fleet-maintenance' });
  let closed = false;
  const close = async () => {
    if (closed) return;
    await db.close();
    closed = true;
  };
  defer(close);
  return { db, dbPath, close, defer };
}
const days = (n) => new Date(Date.now() - n * 86400000).toISOString();

async function fill(db) {
  const put = (collection, id, payload) => db.putRecord(collection, id, { id, ...payload });
  for (const assetId of ['V1', 'V2', 'V3'])
    await db.putRecord('fleet.vehicles', assetId, {
      assetId,
      plate: 'ABC1D2' + assetId[1],
      odometer: 100,
      hourmeter: 0,
    });
  for (let i = 0; i < 60; i++) {
    const assetId = 'V' + ((i % 3) + 1);
    await put('fleet.fuelings', 'F' + i, {
      assetId,
      liters: 10,
      totalMinor: 1000 + i,
      odometer: 200 + i,
      occurredAt: days(i * 3),
    });
    await put('maintenance.work-orders', 'O' + i, {
      assetId,
      title: 'OS ' + i,
      type: 'corrective',
      status: i % 2 ? 'completed' : 'draft',
      totalCostMinor: i % 5 ? 500 : 0,
      openedAt: days(i * 3),
      completedAt: i % 2 ? days(i * 3) : null,
    });
    await put('fleet-maintenance.finance', 'E' + i, {
      direction: i % 7 ? 'expense' : 'income',
      amountMinor: 300 + i,
      description: 'Lançamento ' + i,
      allocation: { kind: 'vehicle', id: assetId },
      metadata: i % 4 ? { assetId } : { assetId, occurredAt: days(i * 3) },
      ...(i % 4 ? { occurredAt: i % 9 ? days(i * 3) : days(i * 3).slice(0, 10) } : {}),
      dueDate: i % 3 ? days(i - 40) : null,
      settlements: i % 10 ? [] : [{ id: 's' + i, amountMinor: 100 }],
    });
  }
  await put('fleet-maintenance.finance', 'SEM-DATA', {
    direction: 'expense',
    amountMinor: 77,
    description: 'Sem data',
    allocation: { kind: 'vehicle', id: 'V1' },
  });
  await put('finance.payments', 'P1', { entryId: 'fuel:F1', amountMinor: 1, paidAt: days(1) });
}

test('consulta nativa e alternativa em memória devolvem o mesmo', async (t) => {
  const { db } = await database(t);
  for (let i = 0; i < 80; i++)
    await db.putRecord('t.items', 'R' + String(i).padStart(3, '0'), {
      n: i % 13,
      text: 'grupo ' + (i % 4),
      on: i % 2 === 0,
      file: 'x'.repeat(i),
      ...(i % 5 ? { at: days(i % 11) } : {}),
      nested: i % 3 ? { key: 'k' + (i % 6) } : null,
    });
  await db.softDeleteRecord('t.items', 'R004');
  const native = createQueries(db),
    memory = createQueries({ listRecords: db.listRecords, recordHistory: db.recordHistory });
  const many = Array.from({ length: 30 }, (_, i) => 'k' + i);
  const cases = {
    select: [
      {},
      { where: [['on', 'eq', true]], fields: ['$id', '$version', 'nested.key', 'at'] },
      { where: [['at', 'empty']] },
      { where: [['nested.key', 'in', many]] },
      { where: [['nested.key', 'in', ['k1', 'k4']]] },
      { where: [['nested.key', 'in', []]] },
      { where: [['at', 'gte', days(6)]], orderBy: 'at', desc: true, limit: 7 },
      {
        where: [
          ['n', 'gt', 3],
          ['n', 'lte', 9],
        ],
        orderBy: 'n',
        omit: ['file'],
      },
    ],
    aggregate: [
      { sum: ['n'], max: ['at'] },
      { groupBy: ['text'], sum: ['n'], max: ['n'] },
      { where: [['n', 'gt', 100]], sum: ['n'], max: ['n'] },
    ],
    latest: [
      { partition: ['text'], by: 'at' },
      { partition: ['text', 'n'], by: 'at', where: [['on', 'eq', true]] },
    ],
    selectHistory: [{ fields: ['n', 'at'] }],
  };
  const order = (rows) =>
    rows
      .map((r) =>
        JSON.stringify(r, (_key, value) =>
          value && typeof value === 'object' && !Array.isArray(value)
            ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
            : value,
        ),
      )
      .sort();
  for (const [method, list] of Object.entries(cases))
    for (const options of list) {
      const [a, b] = [await native[method]('t.items', options), await memory[method]('t.items', options)];
      if (options.orderBy) assert.deepEqual(a, b);
      else assert.deepEqual(order(a), order(b), method + ' ' + JSON.stringify(options));
    }
  await assert.rejects(async () => native.select('t.items', { where: [["n') OR 1=1 --", 'eq', 1]] }), /inválido/);
  await assert.rejects(async () => native.select("x' OR '1'='1", {}), /inválida/);
});

test('painel, agenda, campo e bloqueio não varrem coleções que crescem', async (t) => {
  const { db } = await database(t);
  await fill(db);
  const listed = [];
  const presentation = createFleetMaintenancePresentation({
    persistence: {
      ...db,
      listRecords: (collection, options) => {
        listed.push(collection);
        return db.listRecords(collection, options);
      },
    },
  });
  for (const screen of ['overview', 'schedule', 'field', 'preventive-plans', 'settings', 'tracking'])
    await presentation.load(screen);
  assert.deepEqual(
    listed.filter((collection) => GROWING.includes(collection)),
    [],
  );
  const heavy = (await db.queryPlans()).filter(
    ({ sql, plan }) =>
      sql.includes("'fleet.fuelings'") && plan.some((step) => step.includes('idx_artisys_records_active')),
  );
  assert.deepEqual(heavy, []);
});

test('números do painel são iguais aos do razão completo', async (t) => {
  const { db } = await database(t);
  await fill(db);
  const presentation = createFleetMaintenancePresentation({ persistence: db });
  const overview = await presentation.load('overview'),
    entries = (await presentation.load('finance')).rows.map((r) => r.payload);
  const expense = entries.filter((e) => e.direction === 'expense');
  assert.equal(
    overview.cards.expenseMinor,
    expense.reduce((n, e) => n + e.amountMinor, 0),
  );
  assert.equal(overview.cards.fuelLiters, 600);
  assert.equal(overview.cards.openWorkOrders, 30);
  const limit = Date.now() + 30 * 86400000;
  const pending = expense.filter((e) => e.balanceMinor > 0 && e.dueDate && Date.parse(e.dueDate) <= limit).length;
  const alerted = overview.alerts.filter((a) => a.screen === 'payables').reduce((n, a) => n + a.count, 0);
  assert.ok(pending > 0);
  assert.equal(alerted, pending);
});

test('recorte por período na leitura equivale ao filtro sobre tudo', async (t) => {
  const { db } = await database(t);
  await fill(db);
  const presentation = createFleetMaintenancePresentation({ persistence: db });
  const all = (await presentation.load('finance')).rows;
  for (const [from, to] of [
    [days(30).slice(0, 10), days(0).slice(0, 10)],
    [days(90).slice(0, 10), days(60).slice(0, 10)],
    [days(12).slice(0, 10), undefined],
  ]) {
    const bounds = periodBounds({ from, to });
    const expected = all.filter((r) => inPeriod(r.payload.occurredAt, bounds)).map((r) => r.id);
    const received = (await presentation.load('finance', { from, to })).rows.map((r) => r.id);
    assert.ok(expected.length > 0);
    assert.deepEqual(received, expected);
  }
  assert.equal((await presentation.action('analytics', 'query', {})).undatedCount, 1);
});

test('lançamentos paginados trazem totais do filtro inteiro', async (t) => {
  const { db } = await database(t);
  await fill(db);
  const presentation = createFleetMaintenancePresentation({ persistence: db });
  const all = (await presentation.load('finance', { assetId: 'V1' })).rows;
  const page = await presentation.load('finance', { assetId: 'V1', page: { limit: 5, offset: 5 } });
  assert.deepEqual(page.rows, all.slice(5, 10));
  assert.deepEqual(page.pagination, { total: all.length, offset: 5, limit: 5 });
  assert.equal(
    page.totals.incomeMinor - page.totals.expenseMinor,
    all.reduce((n, r) => n + (r.payload.direction === 'income' ? 1 : -1) * r.payload.amountMinor, 0),
  );
  const found = await presentation.load('finance', { page: { limit: 5, search: 'abastecimento F59' } });
  assert.deepEqual(
    found.rows.map((r) => r.id),
    ['fuel:F59'],
  );
});

test('índices entram em banco existente sem tocar nos registros', async (t) => {
  const { db, dbPath, close, defer } = await database(t);
  await fill(db);
  const before = await db.listRecords('fleet.fuelings');
  await close();
  const raw = new DatabaseSync(dbPath);
  try {
    raw.exec('DROP INDEX idx_artisys_q_fuel_odometer');
    raw.exec('DROP INDEX idx_artisys_q_alert_date; CREATE INDEX idx_artisys_q_alert_date ON __artisys_records(id)');
  } finally {
    raw.close();
  }
  const reopened = await openProductPersistence({ dbPath, productId: 'fleet-maintenance' });
  defer(() => reopened.close());
  assert.deepEqual(await reopened.listRecords('fleet.fuelings'), before);
  const check = new DatabaseSync(dbPath);
  try {
    const sql = (name) => check.prepare('SELECT sql FROM sqlite_master WHERE name=?').get(name)?.sql ?? '';
    assert.match(sql('idx_artisys_q_fuel_odometer'), /fleet\.fuelings/);
    assert.match(sql('idx_artisys_q_alert_date'), /tracking\.alerts/);
  } finally {
    check.close();
  }
});

test('vigilância grava contatos em lote, sem acumular histórico, e limita alertas lidos', async (t) => {
  const { dir, defer } = await temporary(t);
  const host = await createStandaloneHost({ dataDir: join(dir, 'data') });
  defer(() => host.close());
  const watch = createWatch(host.persistence, {});
  const links = Array.from({ length: 50 }, (_, i) => ({ deviceId: i + 1, active: true, guardedAt: days(1) }));
  for (const minutesAgo of [9, 6, 3]) {
    const lastUpdate = new Date(Date.now() - minutesAgo * 60000).toISOString();
    const contacts = await watch.remember(links, () => ({ lastUpdate }));
    assert.equal(contacts.get(50).lastContact, lastUpdate);
  }
  const stored = await host.persistence.listRecords('tracking.contacts');
  assert.equal(stored.length, 50);
  assert.equal(stored[0].version, 3);
  assert.equal((await host.persistence.recordHistory('tracking.contacts', '1')).length, 0);
  // Contato sobrevive à falta de resposta do servidor.
  assert.ok((await watch.remember(links, () => undefined)).get(1).lastContact);

  for (let i = 0; i < 150; i++)
    await host.persistence.putRecord('tracking.alerts', 'event-1-' + i, {
      id: 'event-1-' + i,
      assetId: 'V1',
      deviceId: 1,
      alert: 'Alarme GPS',
      at: new Date(Date.now() - i * 60000).toISOString(),
    });
  const alerts = await watch.list();
  assert.equal(alerts.length, 100);
  assert.equal(alerts[0].id, 'event-1-0');
});
