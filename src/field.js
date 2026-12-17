import { createEntityRepository } from '../shared/core.mjs';
const required = (v, label, max = 200) => {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max) throw Error('Informe ' + label + ' válido.');
  return v.trim();
};
const iso = (v) => {
  if (typeof v !== 'string' || !Number.isFinite(Date.parse(v)) || Date.parse(v) > Date.now() + 300000)
    throw Error('Horário de captura inválido.');
  return new Date(v).toISOString();
};
const digest = async (v) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
export function createFieldService({ persistence, fleet, checklists, orders }) {
  const templates = createEntityRepository(persistence, { collection: 'field.templates' });
  const closeouts = createEntityRepository(persistence, { collection: 'field.closeouts' });
  const active = (p) => ['authorized', 'in-progress', 'in-transit'].includes(p.status);
  async function latestInspections() {
    const map = new Map();
    for (const r of await checklists.list()) {
      const p = r.payload;
      if (!p.fieldInspection) continue;
      const key = p.assetId + '|' + p.templateId,
        old = map.get(key);
      if (
        !old ||
        String(p.capturedAt) > String(old.capturedAt) ||
        (p.capturedAt === old.capturedAt && String(p.receivedAt) > String(old.receivedAt))
      )
        map.set(key, p);
    }
    return [...map.values()];
  }
  async function blocked(assetId) {
    return (await latestInspections()).some(
      (p) => p.assetId === assetId && p.items.some((i) => i.critical && i.answer === 'fail'),
    );
  }
  async function availability() {
    const [v, work, services, freights, equipment, inspections] = await Promise.all([
      fleet.vehicles.list(),
      orders.list(),
      persistence.listRecords('commercial.service-orders'),
      persistence.listRecords('freight.orders'),
      persistence.listRecords('fleet.equipment'),
      latestInspections(),
    ]);
    return v.map((r) => {
      const p = r.payload,
        assetId = p.assetId,
        reasons = [];
      if (p.archivedAt) reasons.push('Veículo arquivado');
      if (inspections.some((i) => i.assetId === assetId && i.items.some((x) => x.critical && x.answer === 'fail')))
        reasons.push('Checklist crítico reprovado');
      if (
        equipment.some(
          (e) =>
            e.payload.assetId === assetId &&
            (e.payload.inspectionStatus === 'blocked' ||
              !e.payload.inspectionDue ||
              Date.parse(e.payload.inspectionDue) < Date.now()),
        )
      )
        reasons.push('Equipamento com inspeção pendente ou bloqueada');
      const busy =
        work.some((x) => x.payload.assetId === assetId && x.payload.status === 'in-progress') ||
        services.some((x) => x.payload.assetId === assetId && x.payload.status === 'in-progress') ||
        freights.some((x) => x.payload.vehicleAssetId === assetId && x.payload.status === 'in-transit');
      return { assetId, plate: p.plate, state: reasons.length ? 'blocked' : busy ? 'busy' : 'available', reasons };
    });
  }
  async function load(context = {}) {
    const [vehicles, t, work, services, freights, inspections] = await Promise.all([
      availability(),
      templates.list(),
      orders.list(),
      persistence.listRecords('commercial.service-orders'),
      persistence.listRecords('freight.orders'),
      latestInspections(),
    ]);
    const jobs = [
      ...work.map((r) => ({
        id: r.id,
        kind: 'maintenance',
        assetId: r.payload.assetId,
        title: r.payload.title,
        status: r.payload.status,
      })),
      ...services.map((r) => ({
        id: r.id,
        kind: 'service',
        assetId: r.payload.assetId,
        title: r.payload.description,
        status: r.payload.status,
        operator: r.payload.operator,
        scheduledAt: r.payload.scheduledAt,
      })),
      ...freights.map((r) => ({
        id: r.id,
        kind: 'freight',
        assetId: r.payload.vehicleAssetId,
        title: r.payload.cargoDescription,
        status: r.payload.status,
        driver: r.payload.driverPartyId,
      })),
    ].filter(active);
    const execution = (await closeouts.list())
      .map((r) => r.payload)
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .slice(0, 100);
    return {
      vehicles,
      execution,
      templates: t.map((r) => ({ ...r.payload, version: r.version })),
      jobs,
      inspections: inspections.map((p) => ({
        id: p.id,
        assetId: p.assetId,
        title: p.title,
        status: p.status,
        capturedAt: p.capturedAt,
      })),
      role: context.actor?.roles ?? [],
    };
  }
  async function saveTemplate(i) {
    const id = required(i.id, 'código'),
      title = required(i.title, 'título'),
      prior = await templates.get(id);
    if (
      (prior && i.expectedVersion !== prior.version) ||
      (!prior && i.expectedVersion != null && i.expectedVersion !== 0)
    )
      throw Error('Modelo atualizado. Reabra antes de salvar.');
    if (!Array.isArray(i.items) || !i.items.length || i.items.length > 50) throw Error('Informe entre 1 e 50 itens.');
    const items = i.items.map((x) => ({
      id: required(x.id, 'código do item', 80),
      label: required(x.label, 'descrição do item'),
      critical: x.critical === true,
    }));
    if (new Set(items.map((x) => x.id)).size !== items.length) throw Error('Códigos de itens duplicados.');
    return templates.save({ id, title, items }, { expectedVersion: prior?.version ?? 0 });
  }
  async function submit(i, context = {}) {
    const id = required(i.id, 'identificador'),
      assetId = required(i.assetId, 'veículo'),
      templateId = required(i.templateId, 'modelo'),
      capturedAt = iso(i.capturedAt);
    const actorId = context.actor?.id ?? 'local-internal',
      notes = typeof i.notes === 'string' ? i.notes.trim().slice(0, 2000) : '';
    if (!i.answers || typeof i.answers !== 'object' || Array.isArray(i.answers))
      throw Error('Responda todos os itens.');
    const signature = await digest(
      JSON.stringify([
        assetId,
        templateId,
        i.templateVersion,
        capturedAt,
        notes,
        Object.entries(i.answers).sort(),
        actorId,
      ]),
    );
    const old = await checklists.get(id, { includeDeleted: true });
    if (old) {
      if (!old.deletedAt && old.payload.fieldInspection && old.payload.requestHash === signature) return old;
      throw Error('Identificador em conflito com outra inspeção.');
    }
    const v = await fleet.vehicles.get(assetId);
    if (!v || v.payload.archivedAt) throw Error('Veículo inexistente ou arquivado.');
    const model = await templates.get(templateId);
    if (!model || model.version !== i.templateVersion)
      throw Error('Modelo alterado. Atualize o checklist antes de enviar.');
    if (Object.keys(i.answers).length !== model.payload.items.length) throw Error('Responda todos os itens.');
    const items = model.payload.items.map((x) => {
      const answer = i.answers[x.id];
      if (!['pass', 'fail', 'na'].includes(answer) || (x.critical && answer === 'na'))
        throw Error('Resposta inválida: ' + x.label);
      return { ...x, answer };
    });
    if (items.some((x) => x.answer === 'fail') && !notes) throw Error('Informe observações sobre a reprovação.');
    return checklists.save(
      {
        id,
        assetId,
        templateId,
        templateVersion: model.version,
        title: model.payload.title,
        items,
        notes,
        status: items.some((x) => x.answer === 'fail') ? 'attention' : 'ok',
        capturedAt,
        receivedAt: new Date().toISOString(),
        actorId,
        fieldInspection: true,
        requestHash: signature,
      },
      { expectedVersion: 0 },
    );
  }
  async function logExecution(i, context = {}) {
    const id = required(i.id, 'identificador'),
      jobId = required(i.jobId, 'serviço'),
      kind = i.jobKind;
    const collections = {
      service: 'commercial.service-orders',
      maintenance: 'maintenance.work-orders',
      freight: 'freight.orders',
    };
    if (!Object.hasOwn(collections, kind)) throw Error('Tipo de atividade inválido.');
    const startedAt = iso(i.startedAt),
      endedAt = iso(i.endedAt),
      workedHours = (Date.parse(endedAt) - Date.parse(startedAt)) / 3600000;
    if (!(workedHours > 0 && workedHours <= 24)) throw Error('Informe um intervalo de até 24 horas.');
    const notes = required(i.notes, 'relato', 2000),
      actorId = context.actor?.id ?? 'local-internal',
      hash = await digest(JSON.stringify([kind, jobId, startedAt, endedAt, notes, actorId]));
    const old = await closeouts.get(id);
    if (old) {
      if (old.payload.requestHash === hash) return old;
      throw Error('Identificador em conflito.');
    }
    const rec = await persistence.getRecord(collections[kind], jobId);
    if (!rec || !['in-progress', 'in-transit', 'completed'].includes(rec.payload.status))
      throw Error('Atividade precisa estar iniciada.');
    const job = rec.payload,
      assetId = job.assetId ?? job.vehicleAssetId,
      actualStart = Date.parse(job.startedAt ?? job.departedAt),
      actualEnd = Date.parse(job.completedAt ?? new Date().toISOString());
    if (
      (Number.isFinite(actualStart) && Date.parse(startedAt) < actualStart - 60000) ||
      (Number.isFinite(actualEnd) && Date.parse(endedAt) > actualEnd + 60000)
    )
      throw Error('Horário fora da execução registrada.');
    return closeouts.save(
      {
        id,
        jobId,
        jobKind: kind,
        assetId,
        startedAt,
        endedAt,
        workedHours,
        notes,
        actorId,
        receivedAt: new Date().toISOString(),
        requestHash: hash,
      },
      { expectedVersion: 0 },
    );
  }
  return {
    screens: { field: { kind: 'workspace', load, actions: { saveTemplate, submit, logExecution } } },
    blocked,
    availability,
  };
}
