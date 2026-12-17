import crypto from 'node:crypto';
export const AGRO_CONTRACT_VERSION = '1.0';
export const AGRO_EVENTS = new Set([
  'machine.registered',
  'machine.hours.recorded',
  'machine.usage.recorded',
  'fueling.recorded',
  'maintenance.completed',
  'machine.cost.updated',
  'field-operation.machine-used',
]);
export function createAgroEvent({
  event,
  source,
  entityId,
  data = {},
  links = {},
  eventId = crypto.randomUUID(),
  occurredAt = new Date().toISOString(),
}) {
  if (!AGRO_EVENTS.has(event) || !source || !entityId) throw new Error('Evento ArtiSys Agro v1 inválido');
  return { schemaVersion: AGRO_CONTRACT_VERSION, eventId, event, source, entityId, occurredAt, data, links };
}
