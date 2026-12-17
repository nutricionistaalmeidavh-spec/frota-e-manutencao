import { createDossierService } from './dossier.js';
import { exportDossier } from './dossier-export.js';
import { createReportingCenter } from './reporting-center.js';
import { buildReportData } from './reporting-data.js';
import { buildAlerts, PAGED_COLLECTIONS } from './ux-performance.js';
import {
  reportFilter,
  financialDate,
  financeAsset,
  warningLead,
  preventiveAlert,
  companyIdentity,
} from './refinements.js';
import { createFieldService } from './field.js';
import { fuelConsumption, vehicleEconomics, periodBounds, inPeriod, quoteMinimum, utilization } from './analytics.js';
import { createFleetImport } from './fleet-import.js';
import { createTrackingService } from './tracking.js';
import { monthlyVehicleResults } from './dashboard.js';
import { createCommercialServices } from './commercial.js';
import { createFunctionalPresentation, createEntityRepository } from '../shared/core.mjs';
import {
  createMaintenancePlan,
  maintenanceDueState,
  createMaintenanceWorkOrder,
  addMaintenanceItem,
  authorizeMaintenanceOrder,
  startMaintenanceOrder,
  completeMaintenanceOrder,
  cancelMaintenanceOrder,
} from '../shared/domain-maintenance.mjs';
import { createFleetMaintenanceShellModel } from './ui.js';
import { createFleetRepositories } from './catalog.js';
import { fleetOperationalSummary, fleetDocumentState } from './operations.js';
import { createFleetExpense } from './finance.js';
import { createInventoryService } from './inventory.js';
import { createDocumentService } from './documents.js';
import { createSecurityService } from './security.js';
import { createTransportIntegration } from './transportes/integration.mjs';
import { createOperationalServices } from './fleet-operations.js';
const rows = (r) => r.map((x) => x.payload),
  open = (o) => !['completed', 'cancelled'].includes(o.status),
  required = (r, l) => {
    if (!r) throw new Error(`${l} not found.`);
    return r;
  };
export function createFleetMaintenancePresentation({
  persistence,
  localRuntime = null,
  recovery = null,
  capabilities = [],
  trackingApi,
} = {}) {
  const fleet = createFleetRepositories(persistence),
    plans = createEntityRepository(persistence, { collection: 'maintenance.plans' }),
    orders = createEntityRepository(persistence, { collection: 'maintenance.work-orders' }),
    checklists = createEntityRepository(persistence, { collection: 'fleet-maintenance.checklists' }),
    finance = createEntityRepository(persistence, { collection: 'fleet-maintenance.finance' }),
    inventory = createInventoryService(persistence),
    documents = createDocumentService(persistence),
    security = createSecurityService(persistence),
    shell = createFleetMaintenanceShellModel({ capabilities });
  const companyRepo = createEntityRepository(persistence, { collection: 'fleet-maintenance.company' });
  const getCompany = async () => (await companyRepo.get('company'))?.payload ?? null;
  const commercial = createCommercialServices({ persistence, fleet, getCompany });
  const transport = createTransportIntegration({ persistence, fleet, finance });
  const operational = createOperationalServices({ fleet, finance, orders, inventory, assertVehicle });
  const field = createFieldService({ persistence, fleet, checklists, orders });
  const payments = createEntityRepository(persistence, { collection: 'finance.payments' });
  async function mut(id, fn, input) {
    const c = required(await orders.get(id), 'Work order');
    if (input?.expectedVersion != null && Number(input.expectedVersion) !== c.version)
      throw new Error('A ordem de serviço mudou. Reabra antes de continuar.');
    return orders.save(fn(c.payload, input), { expectedVersion: c.version });
  }
  const numeric = (value, label) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) throw new TypeError(label + ' deve ser zero ou positivo.');
    return n;
  };
  async function assertVehicle(assetId) {
    const v = await fleet.vehicles.get(String(assetId ?? ''));
    if (!v) throw new Error('Veículo não encontrado. Cadastre-o antes de continuar.');
    return v;
  }
  async function vehicleReferences(id) {
    const result = [];
    for (const c of await persistence.listCollections({ includeDeleted: true })) {
      if (c === 'fleet.vehicles' || c.startsWith('security-')) continue;
      for (const r of await persistence.listRecords(c, { includeDeleted: true })) {
        const v = r.payload;
        if (
          v.assetId === id ||
          v.vehicleAssetId === id ||
          (v.allocation?.kind === 'vehicle' && v.allocation.id === id) ||
          v.metadata?.vehicleAssetId === id
        ) {
          result.push({
            collection: c,
            id: r.id,
            status: v.status ?? (v.active === true ? 'active' : null),
            deletedAt: r.deletedAt,
          });
        }
      }
    }
    return result;
  }
  async function archiveVehicle({ id, expectedVersion }) {
    const current = await assertVehicle(id);
    if (expectedVersion != null && Number(expectedVersion) !== current.version) throw Error('Veículo atualizado.');
    const refs = await vehicleReferences(id);
    if ((await persistence.getRecord('tracking.links', id))?.payload.active)
      throw Error('Revogue o dispositivo GPS antes de arquivar o veículo.');
    if (
      refs.some(
        (r) =>
          !r.deletedAt &&
          ((['maintenance.work-orders', 'commercial.service-orders', 'freight.orders'].includes(r.collection) &&
            !['completed', 'cancelled'].includes(r.status)) ||
            (r.collection === 'fleet.tires' && r.status === 'installed') ||
            (r.collection === 'tracking.links' && r.status === 'active')),
      )
    )
      throw Error('Veículo possui vínculos operacionais ativos.');
    return fleet.vehicles.save(
      { ...current.payload, archivedAt: new Date().toISOString() },
      { expectedVersion: current.version },
    );
  }
  async function purgeVehicle({ id, confirmation, expectedVersion }) {
    const current = await persistence.getRecord('fleet.vehicles', id, { includeDeleted: true });
    if (!current) throw Error('Veículo não encontrado.');
    if (confirmation !== id) throw Error('Confirmação inválida: digite o código exato do veículo.');
    if (expectedVersion != null && Number(expectedVersion) !== current.version) throw Error('Veículo atualizado.');
    if ((await vehicleReferences(id)).length)
      throw Error('Exclusão definitiva impedida: existe vínculo histórico. Arquive o veículo.');
    return persistence.purgeRecord('fleet.vehicles', id, { expectedVersion: current.version });
  }
  async function reactivateVehicle({ id, expectedVersion }) {
    const current = await assertVehicle(id);
    if (expectedVersion != null && Number(expectedVersion) !== current.version) throw Error('Veículo atualizado.');
    return fleet.vehicles.save({ ...current.payload, archivedAt: null }, { expectedVersion: current.version });
  }
  async function saveVehicle(input) {
    const { expectedVersion, archivedAt: _archive, ...changes } = input ?? {};
    const id = String(changes.assetId ?? '').trim(),
      existing = id ? await fleet.vehicles.get(id) : null;
    const plate = String(changes.plate ?? existing?.payload.plate ?? '')
      .trim()
      .toUpperCase();
    if (plate && !/^[A-Z]{3}-?\d[0-9A-Z]\d{2}$/.test(plate) && !/^MAQ-[A-Z0-9]{1,16}$/.test(plate))
      throw Error('Placa inválida. Para máquina, use MAQ-código.');
    if (!id || !plate) throw new Error('Informe o código e a placa do veículo.');
    const odometer = numeric(changes.odometer ?? existing?.payload.odometer ?? 0, 'Quilometragem'),
      hourmeter = numeric(changes.hourmeter ?? existing?.payload.hourmeter ?? 0, 'Horímetro');
    if (
      existing &&
      (odometer < Number(existing.payload.odometer ?? 0) || hourmeter < Number(existing.payload.hourmeter ?? 0))
    )
      throw new Error('Leituras não podem diminuir. Use uma leitura igual ou superior à anterior.');
    const version = existing?.version ?? 0;
    if (expectedVersion != null && Number(expectedVersion) !== version)
      throw new Error('Este veículo mudou desde que foi aberto. Atualize a lista antes de salvar.');
    if (
      (await fleet.vehicles.list()).some(
        (r) => r.id !== id && r.payload.plate?.replace('-', '') === plate.replace('-', ''),
      )
    )
      throw Error('Placa já cadastrada.');
    const raw = existing ? await persistence.getRecord('fleet.vehicles', id) : null;
    const stored = raw && odometer === existing.payload.odometer ? raw.payload.odometer : odometer;
    const next = {
      ...existing?.payload,
      ...changes,
      assetId: id,
      plate,
      odometer: stored,
      hourmeter,
      metadata: { ...existing?.payload.metadata, ...changes.metadata },
    };
    return fleet.vehicles.save(next, { expectedVersion: version });
  }
  async function recordVehicleReading(input) {
    const { assetId, expectedVersion, ...changes } = input ?? {};
    const existing = await assertVehicle(assetId);
    const current = existing.payload;
    const odometer = numeric(changes.odometer ?? current.odometer, 'Quilometragem'),
      hourmeter = numeric(changes.hourmeter ?? current.hourmeter, 'Horímetro');
    if (odometer < current.odometer || hourmeter < current.hourmeter)
      throw new Error('Leituras não podem voltar no tempo. Confira os valores atuais.');
    if (expectedVersion != null && Number(expectedVersion) !== existing.version)
      throw new Error('Este veículo recebeu outra atualização. Reabra o registro antes de salvar.');
    const when = changes.recordedAt ? new Date(changes.recordedAt) : new Date();
    if (!Number.isFinite(when.getTime())) throw new Error('Data da leitura inválida.');
    return fleet.vehicles.save(
      { ...current, odometer, hourmeter, lastReadingAt: when.toISOString() },
      { expectedVersion: existing.version },
    );
  }
  async function savePlan(input, { create = false } = {}) {
    const { expectedVersion, ...changes } = input ?? {};
    const id = String(changes.id ?? '').trim();
    const prior = id ? await plans.get(id) : null;
    if (create && prior) throw new Error('Já existe um plano com esse código.');
    if (!create && !prior) throw new Error('Plano não encontrado.');
    const version = prior?.version ?? 0;
    if (expectedVersion != null && Number(expectedVersion) !== version)
      throw new Error('O plano foi alterado. Atualize antes de salvar.');
    await assertVehicle(changes.assetId ?? prior?.payload.assetId);
    if (create) {
      const p = createMaintenancePlan(changes);
      warningLead(p.trigger.metric, p.trigger.interval, p.metadata.warningLead);
      return plans.save(p, { expectedVersion: 0 });
    }
    const current = prior.payload;
    const candidate = { ...current, ...changes, trigger: { ...current.trigger, ...changes.trigger } };
    const checked = createMaintenancePlan({ ...candidate, metadata: { ...current.metadata, ...changes.metadata } });
    warningLead(checked.trigger.metric, checked.trigger.interval, checked.metadata.warningLead);
    return plans.save(
      {
        ...current,
        ...checked,
        currentReading: current.currentReading,
        lastReadingAt: current.lastReadingAt,
        lastCompletedAt: current.lastCompletedAt,
      },
      { expectedVersion: version },
    );
  }
  async function createOrder(input) {
    await assertVehicle(input?.assetId);
    if (input?.type === 'preventive') {
      if (!input?.sourceRef) throw new Error('Escolha o plano preventivo para a OS.');
      const plan = required(await plans.get(input.sourceRef), 'Preventive plan');
      if (plan.payload.assetId !== input.assetId) throw new Error('Plano preventivo não pertence a este veículo.');
    }
    return orders.save(createMaintenanceWorkOrder(input), { expectedVersion: 0 });
  }
  async function livePlanRecords() {
    const [v, all, orderRecords] = await Promise.all([fleet.vehicles.list(), plans.list(), orders.list()]);
    const vehicles = new Map(v.map((x) => [x.payload.assetId, x.payload]));
    return all.map((record) => {
      const p = record.payload,
        metric = p.trigger.metric;
      const completed = orderRecords
        .filter(
          (x) =>
            x.payload.status === 'completed' &&
            x.payload.type === 'preventive' &&
            x.payload.sourceRef === p.id &&
            x.payload.assetId === p.assetId,
        )
        .sort((a, b) => String(b.payload.completedAt).localeCompare(String(a.payload.completedAt)));
      const last = completed[0]?.payload;
      let baseline = p.trigger.baseline;
      if (last) baseline = metric === 'calendar-days' ? last.completedAt : Number(last.meterReading ?? baseline);
      const reading = metric === 'calendar-days' ? null : Number(vehicles.get(p.assetId)?.[metric] ?? baseline);
      const effective = {
        ...p,
        trigger: { ...p.trigger, baseline },
        currentReading: metric === 'calendar-days' ? null : Math.max(reading, Number(baseline)),
        lastCompletedAt: last?.completedAt ?? p.lastCompletedAt,
      };
      const due = maintenanceDueState(effective),
        remaining =
          metric === 'calendar-days' ? Math.ceil((Date.parse(due.dueAt) - Date.now()) / 86400000) : due.remaining;
      return {
        ...record,
        due: {
          ...due,
          ...preventiveAlert({
            metric,
            interval: p.trigger.interval,
            remaining,
            due: due.due,
            lead: p.metadata?.warningLead,
          }),
        },
        lastCompletedAt: effective.lastCompletedAt,
      };
    });
  }
  async function finishOrder(input) {
    const current = required(await orders.get(input.id), 'Work order');
    if (input.expectedVersion != null && Number(input.expectedVersion) !== current.version)
      throw new Error('A ordem de serviço mudou. Reabra antes de continuar.');
    if (current.payload.status !== 'in-progress') throw new Error('Only in-progress work order can complete.');
    const v = await assertVehicle(current.payload.assetId);
    let meterReading = input.meterReading;
    if (current.payload.type === 'preventive' && current.payload.sourceRef) {
      const plan = required(await plans.get(current.payload.sourceRef), 'Preventive plan');
      if (plan.payload.assetId !== current.payload.assetId) throw new Error('Plano não pertence ao veículo da OS.');
      const metric = plan.payload.trigger.metric;
      if (metric !== 'calendar-days') {
        const currentReading = Number(v.payload[metric] ?? 0);
        meterReading = meterReading == null ? currentReading : Number(meterReading);
        if (!Number.isFinite(meterReading) || meterReading < currentReading)
          throw new Error('Leitura de conclusão inferior à leitura canônica do veículo.');
      }
    }
    await operational.verifyParts(current.payload);
    const next = completeMaintenanceOrder(current.payload, { ...input, meterReading });
    return orders.save(next, { expectedVersion: current.version });
  }
  async function allFinanceRecords() {
    const records = [
      ...(await operational.allFinanceRecords()),
      ...(await commercial.financeRecords()),
      ...(await transport.financeRecords()),
    ];
    if (new Set(records.map((x) => x.id)).size !== records.length)
      throw Error('Conflito de identificadores financeiros.');
    const settled = new Map();
    for (const r of await payments.list()) {
      const p = r.payload,
        a = settled.get(p.entryId) ?? [];
      a.push({ id: p.id, amountMinor: p.amountMinor, paidAt: p.paidAt });
      settled.set(p.entryId, a);
    }
    return records.map((r) => {
      const p = r.payload,
        settlements = [...(p.settlements ?? []), ...(p.direction === 'expense' ? (settled.get(p.id) ?? []) : [])],
        settledMinor = settlements.reduce((n, s) => n + s.amountMinor, 0);
      return {
        ...r,
        payload: {
          ...p,
          occurredAt: p.occurredAt ?? p.metadata?.occurredAt ?? null,
          settlements,
          settledMinor,
          balanceMinor: p.amountMinor - settledMinor,
          status: settledMinor >= p.amountMinor ? 'settled' : 'open',
        },
      };
    });
  }
  async function payables() {
    return (await allFinanceRecords()).filter((r) => r.payload.direction === 'expense');
  }
  async function settlePayable(i) {
    const entry = (await payables()).find((r) => r.id === i.id);
    if (!entry) throw Error('Despesa não encontrada.');
    const id = String(i.paymentId ?? '').trim();
    if (!id) throw Error('Identificador do pagamento obrigatório.');
    const old = await payments.get(id);
    const amountMinor = Number(i.amountMinor);
    if (old) {
      if (old.payload.entryId === i.id && old.payload.amountMinor === amountMinor) return old;
      throw Error('Identificador do pagamento em conflito.');
    }
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > entry.payload.balanceMinor)
      throw Error('Valor excede o saldo ou é inválido.');
    return payments.save(
      {
        id,
        entryId: entry.id,
        assetId:
          entry.payload.allocation?.kind === 'vehicle'
            ? entry.payload.allocation.id
            : entry.payload.metadata?.vehicleAssetId,
        amountMinor,
        paidAt: new Date().toISOString(),
      },
      { expectedVersion: 0 },
    );
  }
  async function economics({ from, to } = {}) {
    const input = { from, to };
    const [vr, er, fr, tr, jr, mr, eq] = await Promise.all([
      fleet.vehicles.list(),
      allFinanceRecords(),
      fleet.fuelings.list(),
      persistence.listRecords('freight.orders'),
      persistence.listRecords('commercial.service-orders'),
      orders.list(),
      persistence.listRecords('fleet.equipment'),
    ]);
    const vehicles = rows(vr),
      entries = rows(er),
      fuel = rows(fr),
      freights = rows(tr),
      jobs = rows(jr),
      maintenance = rows(mr);
    const measurements = fuel.map((x) => ({ assetId: x.assetId, odometer: x.odometer, occurredAt: x.occurredAt }));
    for (const t of freights) {
      if (t.vehicleAssetId && t.departedAt)
        measurements.push({ assetId: t.vehicleAssetId, odometer: t.odometerStart, occurredAt: t.departedAt });
      if (t.vehicleAssetId && t.completedAt)
        measurements.push({ assetId: t.vehicleAssetId, odometer: t.odometerEnd, occurredAt: t.completedAt });
    }
    for (const r of vr)
      for (const h of await fleet.vehicles.history(r.id)) {
        const p = h.payload;
        if (p?.lastReadingAt) measurements.push({ assetId: r.id, odometer: p.odometer, occurredAt: p.lastReadingAt });
      }
    const bounds = periodBounds(input),
      periodEntries = entries.filter((x) => (!input.from && !input.to) || inPeriod(x.occurredAt, bounds));
    const equipment = rows(eq).map((x) => {
      const own = periodEntries.filter((e) => e.metadata?.equipmentId === x.id),
        revenueMinor = own.filter((e) => e.direction === 'income').reduce((n, e) => n + e.amountMinor, 0),
        expenseMinor = own.filter((e) => e.direction === 'expense').reduce((n, e) => n + e.amountMinor, 0);
      return {
        equipmentId: x.id,
        name: x.name,
        assetId: x.assetId,
        revenueMinor,
        expenseMinor,
        marginMinor: revenueMinor - expenseMinor,
      };
    });
    return {
      vehicles: vehicleEconomics({ vehicles, entries, measurements, ...input }),
      equipment,
      utilization: utilization({ vehicles, jobs, freights, maintenance, ...input }),
      totals: {
        revenueMinor: periodEntries.filter((e) => e.direction === 'income').reduce((n, e) => n + e.amountMinor, 0),
        expenseMinor: periodEntries.filter((e) => e.direction === 'expense').reduce((n, e) => n + e.amountMinor, 0),
      },
      undatedCount: entries.filter((e) => !e.occurredAt).length,
    };
  }

  async function reportRows(type, input = {}) {
    const scope = reportFilter(input);
    const period = { from: scope.from ?? undefined, to: scope.to ?? undefined };
    const [vehicles, entries, orderRecords, fuelRecords] = await Promise.all([
      fleet.vehicles.list(),
      allFinanceRecords(),
      orders.list(),
      fleet.fuelings.list(),
    ]);
    const v = rows(vehicles).filter((x) => scope.vehicle(x.assetId)),
      e = rows(entries),
      os = rows(orderRecords).filter((x) => scope.vehicle(x.assetId) && scope.date(x.completedAt ?? x.openedAt)),
      fuel = rows(fuelRecords).filter((x) => scope.vehicle(x.assetId));
    if (['vehicle-cost', 'operating-cost', 'vehicle-profit'].includes(type))
      return (await economics(period)).vehicles.filter((x) => scope.vehicle(x.assetId));
    if (type === 'equipment-profit') return (await economics(period)).equipment.filter((x) => scope.vehicle(x.assetId));
    if (type === 'vehicle-utilization')
      return (await economics(period)).utilization.filter((x) => scope.vehicle(x.assetId));
    if (type === 'vehicle-documents') {
      const records = await fleet.documents.list();
      return records
        .filter((x) => scope.vehicle(x.payload.assetId) && scope.date(x.payload.expiresAt))
        .map((x) => ({
          assetId: x.payload.assetId,
          documentType: x.payload.type,
          expiresAt: x.payload.expiresAt,
          state: fleetDocumentState(x.payload),
        }));
    }
    if (type === 'maintenance-history')
      return os.map((x) => ({
        id: x.id,
        assetId: x.assetId,
        title: x.title,
        type: x.type,
        status: x.status,
        totalCostMinor: x.totalCostMinor ?? 0,
        completedAt: x.completedAt ?? null,
      }));
    if (type === 'fuel-consumption') {
      return fuelConsumption(fuel).filter((x) => scope.date(x.occurredAt));
    }
    if (type === 'commercial-margin')
      return (await commercial.receivables())
        .filter((r) => scope.vehicle(r.payload.assetId) && scope.date(r.payload.completedAt))
        .map((r) => {
          const p = r.payload;
          return {
            id: p.id,
            assetId: p.assetId,
            customerId: p.customerId,
            priceMinor: p.priceMinor,
            actualCostMinor: p.actualCostMinor,
            marginMinor: p.marginMinor,
            settledMinor: p.settledMinor,
            balanceMinor: p.balanceMinor,
          };
        });
    if (type === 'freight-margin')
      return (await transport.reportRows())
        .filter((x) => scope.vehicle(x.vehicleAssetId) && scope.date(x.completedAt ?? x.departedAt ?? x.createdAt))
        .map((x) => ({
          ...x,
          realizedRevenueMinor: x.status === 'completed' ? x.priceMinor : 0,
          realizedMarginMinor: (x.status === 'completed' ? x.priceMinor : 0) - x.expenseMinor,
          projectedRevenueMinor: ['planned', 'in-transit'].includes(x.status) ? x.priceMinor : 0,
        }));
    throw new Error('Tipo de relatório desconhecido.');
  }
  const trackingService = createTrackingService({ persistence, fleet, security, api: trackingApi });
  const dossier = createDossierService({
    persistence,
    fleet,
    economics,
    allFinanceRecords,
    orders,
    livePlanRecords,
    commercial,
    transport,
    security,
    tracking: trackingService.screens.tracking,
  });
  const reporting = createReportingCenter({
    persistence,
    getCompany,
    security,
    buildData: (input) =>
      buildReportData({
        input,
        legacyRows: reportRows,
        allFinanceRecords,
        economics,
        persistence,
        commercial,
        transport,
        operational,
        livePlanRecords,
      }),
  });
  const screens = {
    overview: {
      kind: 'dashboard',
      async load(context = {}) {
        const [v, d, t, f, p, o, e] = await Promise.all([
            fleet.vehicles.list(),
            fleet.documents.list(),
            fleet.tires.list(),
            fleet.fuelings.list(),
            plans.list(),
            orders.list(),
            finance.list(),
          ]),
          fleetSummary = fleetOperationalSummary({ documents: rows(d), tires: rows(t), fuelings: rows(f) }),
          pp = rows(p);
        const [commercialReceivables, livePlans, equipmentPlans] = await Promise.all([
          commercial.receivables(),
          livePlanRecords(),
          commercial.screens['equipment-plans'].load(),
        ]);
        const canFinance = !context.actor || security.canAccess(context.actor.roles, 'finance:read');
        const alerts = buildAlerts({
          documents: rows(d),
          plans: livePlans,
          equipmentPlans: equipmentPlans.rows,
          vehicles: await field.availability(),
          drivers: rows(await fleet.drivers.list()),
          people: rows(await persistence.listRecords('commercial.people')),
          equipment: rows(await persistence.listRecords('fleet.equipment')),
          canFinance,
          receivables: canFinance ? rows(commercialReceivables) : [],
          freightReceivables: canFinance ? rows(await transport.receivables()) : [],
          payables: canFinance ? rows(await payables()) : [],
        });
        const financeRecords = rows(await allFinanceRecords());
        return {
          alerts,
          monthlyResult: canFinance ? monthlyVehicleResults({ vehicles: rows(v), entries: financeRecords }) : null,
          cards: {
            ...(await transport.dashboard()),
            commercialRevenueMinor: commercialReceivables.reduce((n, r) => n + r.payload.priceMinor, 0),
            commercialBalanceMinor: commercialReceivables.reduce((n, r) => n + r.payload.balanceMinor, 0),
            commercialMarginMinor: commercialReceivables.reduce((n, r) => n + r.payload.marginMinor, 0),
            vehicles: v.length,
            preventivePlans: p.length,
            maintenanceDue:
              livePlans.filter((x) => x.due.due).length + equipmentPlans.rows.filter((x) => x.payload.due).length,
            maintenanceUpcoming: livePlans.filter((x) => !x.due.due && x.due.state === 'upcoming').length,
            maintenanceUpcoming:
              livePlans.filter((x) => x.due.state === 'upcoming').length +
              equipmentPlans.rows.filter((x) => x.payload.state === 'upcoming').length,
            openWorkOrders: rows(o).filter(open).length,
            expiredDocuments: fleetSummary.expiredDocuments,
            expiringDocuments: fleetSummary.expiringDocuments,
            installedTires: fleetSummary.installedTires,
            fuelLiters: fleetSummary.fuelLiters,
            fuelCostMinor: fleetSummary.fuelCostMinor,
            expenseMinor: financeRecords
              .filter((x) => x.direction === 'expense')
              .reduce((s, x) => s + x.amountMinor, 0),
          },
          operational: fleetSummary,
        };
      },
    },
    fleet: {
      kind: 'table-form',
      load: async () => ({ rows: await fleet.vehicles.list() }),
      actions: { save: saveVehicle, remove: archiveVehicle, purge: purgeVehicle, reactivate: reactivateVehicle },
    },
    readings: {
      kind: 'table-form',
      load: async () => ({ rows: await fleet.vehicles.list() }),
      actions: { save: recordVehicleReading },
    },
    'preventive-plans': {
      kind: 'table-form',
      async load() {
        return { rows: await livePlanRecords() };
      },
      actions: { create: (i) => savePlan(i, { create: true }), save: (i) => savePlan(i) },
    },
    'work-orders': {
      kind: 'workflow',
      load: async () => ({ rows: await orders.list() }),
      actions: {
        create: createOrder,
        addItem: ({ id, item, expectedVersion }) => mut(id, addMaintenanceItem, { ...item, expectedVersion }),
        authorize: ({ id, ...i }) => mut(id, authorizeMaintenanceOrder, i),
        start: ({ id, ...i }) => mut(id, startMaintenanceOrder, i),
        complete: finishOrder,
        cancel: ({ id, ...i }) => mut(id, cancelMaintenanceOrder, i),
      },
    },
    schedule: {
      kind: 'calendar',
      async load() {
        const [r, j, f] = await Promise.all([
          orders.list(),
          commercial.screens['service-orders'].load(),
          transport.screens.freights.load(),
        ]);
        const items = [
          ...r
            .filter((x) => open(x.payload))
            .map((x) => ({
              ...x,
              payload: { ...x.payload, agendaType: 'Manutenção', scheduledAt: x.payload.openedAt },
            })),
          ...j.rows
            .filter((x) => open(x.payload))
            .map((x) => ({
              ...x,
              id: 'service:' + x.id,
              payload: {
                ...x.payload,
                id: 'service:' + x.id,
                title: x.payload.description,
                agendaType: 'Serviço externo',
              },
            })),
          ...f.rows
            .filter((x) => open(x.payload))
            .map((x) => ({
              ...x,
              id: 'freight:' + x.id,
              payload: {
                ...x.payload,
                id: 'freight:' + x.id,
                title: x.payload.cargoDescription,
                assetId: x.payload.vehicleAssetId,
                scheduledAt: x.payload.departedAt ?? x.payload.createdAt,
                agendaType: 'Frete',
              },
            })),
        ];
        return {
          rows: items.sort((a, b) =>
            String(a.payload.scheduledAt ?? '').localeCompare(String(b.payload.scheduledAt ?? '')),
          ),
        };
      },
    },
    inventory: {
      kind: 'inventory',
      load: () => operational.stockSnapshot(),
      actions: {
        receive: (i) => operational.applyStock(i, 'in'),
        consume: (i) => operational.applyStock(i, 'out'),
        reserve: ({ sku, quantity, ...m }) => operational.reserveStock(sku, quantity, m),
        release: ({ sku, quantity, ...m }) => inventory.release(sku, quantity, m),
      },
    },
    checklists: {
      kind: 'table-form',
      load: async () => ({ rows: await checklists.list() }),
      actions: {
        save: async (input) => {
          const { expectedVersion, ...changes } = input ?? {};
          const prior = changes.id ? await checklists.get(changes.id) : null;
          await assertVehicle(changes.assetId ?? prior?.payload.assetId);
          if (prior?.payload.fieldInspection) throw Error('Inspeção de campo é imutável. Registre uma nova inspeção.');
          if (changes.fieldInspection || changes.requestHash) throw Error('Use o painel de campo.');
          if (prior && expectedVersion != null && Number(expectedVersion) !== prior.version)
            throw new Error('Checklist alterado em outra operação. Reabra o registro.');
          return checklists.save({ ...prior?.payload, ...changes }, { expectedVersion: prior?.version ?? 0 });
        },
      },
    },
    finance: {
      kind: 'finance',
      load: async (context = {}) => {
        const scope = reportFilter(context);
        return {
          rows: (await allFinanceRecords()).filter(
            (x) => scope.vehicle(financeAsset(x.payload)) && scope.date(financialDate(x.payload)),
          ),
        };
      },
      actions: {
        addExpense: async (i) => {
          await assertVehicle(i?.assetId);
          if (
            /^(fuel:|maintenance:|commercial-income:|commercial-cost:|equipment-maintenance:|freight-income:)/.test(
              i.id,
            )
          )
            throw Error('Código reservado a lançamento automático.');
          return finance.save(createFleetExpense(i), { expectedVersion: 0 });
        },
      },
    },
    payables: {
      kind: 'table-form',
      load: async (context = {}) => {
        const scope = reportFilter(context);
        return {
          rows: (await payables()).filter(
            (x) => scope.vehicle(financeAsset(x.payload)) && scope.date(financialDate(x.payload)),
          ),
        };
      },
      actions: { settle: settlePayable },
    },
    analytics: { kind: 'workspace', load: economics, actions: { query: economics, quote: quoteMinimum } },
    reports: {
      kind: 'reports',
      load: async (ctx) => ({ definitions: documents.definitions, ...(await reporting.load(ctx)) }),
      actions: {
        csv: async ({ type, ...input }) => documents.buildCsv(type, await reportRows(type, input)),
        issue: async ({ type, id, ...input }, ctx) =>
          reporting.issueLegacy(
            documents.buildCsv(type, await reportRows(type, input)),
            id,
            { assetId: input.assetId ?? null, from: input.from ?? null, to: input.to ?? null },
            ctx,
          ),
        preview: reporting.preview,
        emit: reporting.emit,
        download: reporting.download,
        saveFavorite: reporting.saveFavorite,
        removeFavorite: reporting.removeFavorite,
        dossier: dossier.build,
        saveDossier: dossier.save,
        emitDossier: async (i, ctx) => {
          const format = i.format ?? 'pdf',
            mode = i.mode ?? 'executive';
          if (!['pdf', 'xlsx', 'csv'].includes(format) || !['executive', 'technical'].includes(mode))
            throw Error('Formato ou modelo inválido.');
          const data = await dossier.build(i, ctx);
          return reporting.storeDossier(
            {
              bytes: await exportDossier(data, await getCompany(), format, mode),
              format,
              mode,
              filters: { from: data.from, to: data.to, assetIds: data.vehicles.map((x) => x.vehicle.assetId) },
            },
            ctx,
          );
        },
      },
    },
    settings: {
      kind: 'settings',
      load: async () => ({
        accounts: await security.accounts(),
        audit: (await persistence.listRecords('security-audit'))
          .map((r) => r.payload)
          .sort((a, b) => b.at.localeCompare(a.at))
          .slice(0, 50),
        local: { mode: 'local-first', networkRequired: false },
        company: await getCompany(),
        backups: recovery ? await recovery.listBackups() : [],
      }),
      actions: {
        account: (i, { actor }) => security.changeAccount(i, actor),
        saveCompany: async (i) => {
          const old = await companyRepo.get('company');
          if (i.expectedVersion != null && i.expectedVersion !== (old?.version ?? 0))
            throw Error('Configuração alterada.');
          return companyRepo.save({ ...companyIdentity(i), id: 'company' }, { expectedVersion: old?.version ?? 0 });
        },
        backup: (i = {}) => recovery.createBackup(i),
        restore: ({ id, ...o }) => recovery.restoreBackup(id, o),
      },
    },
  };
  const presentation = createFunctionalPresentation({
    shell,
    screens: {
      ...screens,
      ...transport.screens,
      ...operational.screens,
      ...commercial.screens,
      ...field.screens,
      ...trackingService.screens,
      'fleet-import': createFleetImport({ fleet, saveVehicle, orders, finance }),
    },
    services: { security, localRuntime, recovery },
  });
  let writeQueue = Promise.resolve();
  async function guard(screen, action, input) {
    let assetId = null;
    if (
      ['work-orders', 'service-orders', 'fuelings', 'equipment', 'preventive-plans', 'readings', 'checklists'].includes(
        screen,
      ) &&
      ['create', 'save'].includes(action) &&
      input.assetId
    ) {
      const a = await assertVehicle(input.assetId);
      if (a.payload.archivedAt) throw Error('Veículo arquivado e indisponível.');
    }
    if (screen === 'work-orders' && action === 'start') assetId = (await orders.get(input.id))?.payload.assetId;
    if (screen === 'service-orders' && action === 'start')
      assetId = (await persistence.getRecord('commercial.service-orders', input.id))?.payload.assetId;
    if (screen === 'freights' && action === 'dispatch') assetId = input.vehicleAssetId;
    if (screen === 'tires' && action === 'install' && input.assetId) {
      const a = await assertVehicle(input.assetId);
      if (a.payload.archivedAt) throw Error('Veículo arquivado e indisponível.');
    }
    if (!assetId) return;
    const asset = await assertVehicle(assetId);
    if (screen !== 'work-orders' && (await field.blocked(assetId)))
      throw Error('Veículo indisponível: checklist crítico reprovado.');
    if (asset.payload.archivedAt) throw Error('Veículo arquivado e indisponível para operação.');
    const [maintenance, services, freights] = await Promise.all([
      orders.list(),
      persistence.listRecords('commercial.service-orders'),
      persistence.listRecords('freight.orders'),
    ]);
    const occupied =
      maintenance.some(
        (r) =>
          r.payload.assetId === assetId &&
          r.payload.status === 'in-progress' &&
          !(screen === 'work-orders' && r.id === input.id),
      ) ||
      services.some(
        (r) =>
          r.payload.assetId === assetId &&
          r.payload.status === 'in-progress' &&
          !(screen === 'service-orders' && r.id === input.id),
      ) ||
      freights.some(
        (r) =>
          r.payload.vehicleAssetId === assetId &&
          r.payload.status === 'in-transit' &&
          !(screen === 'freights' && r.id === input.id),
      );
    if (occupied) throw Error('Veículo indisponível: ocupado em manutenção, serviço externo ou outra viagem.');
  }
  return Object.freeze({
    ...presentation,
    async load(screen, context = {}) {
      if (context.page && Object.hasOwn(PAGED_COLLECTIONS, screen) && persistence.pageRecords) {
        const result = await persistence.pageRecords(PAGED_COLLECTIONS[screen], context.page);
        return { rows: result.rows, pagination: { total: result.total, offset: result.offset, limit: result.limit } };
      }
      return presentation.load(screen, context);
    },
    action(screen, action, input, context) {
      const execute = async () => {
        await guard(screen, action, input ?? {});
        const result = await presentation.action(screen, action, input, context);
        if (
          context?.actor &&
          !['history', 'starterLog', 'export', 'orderHistory', 'preview', 'restore'].includes(action)
        ) {
          const { username, roles } = context.actor;
          await persistence.putRecord(
            'security-audit',
            crypto.randomUUID(),
            {
              username,
              roles,
              origin: context.origin ?? 'local',
              at: new Date().toISOString(),
              screen,
              action,
              target: String(input?.id ?? input?.assetId ?? input?.username ?? '').slice(0, 120),
            },
            { expectedVersion: 0 },
          );
        }
        return result;
      };
      if ((screen === 'tracking' && action !== 'link') || screen === 'reports') return execute();
      const operation = writeQueue.then(execute);
      writeQueue = operation.catch(() => {});
      return operation;
    },
  });
}
