import { recordMaintenanceReading, maintenanceDueState } from '../shared/domain-maintenance.mjs';
const text = (v, l) => {
    if (typeof v !== 'string' || !v.trim()) throw new TypeError(`${l} is required.`);
    return v.trim();
  },
  meter = (v, l) => {
    if (!Number.isFinite(v) || v < 0) throw new TypeError(`${l} must be zero or positive.`);
    return v;
  };
export function createFleetVehicle({ assetId, plate, odometer = 0, hourmeter = 0, metadata = {} } = {}) {
  return Object.freeze({
    assetId: text(assetId, 'Asset id'),
    plate: text(plate, 'Plate').toUpperCase(),
    odometer: meter(odometer, 'Odometer'),
    hourmeter: meter(hourmeter, 'Hourmeter'),
    lastReadingAt: null,
    metadata: Object.freeze({ ...metadata }),
  });
}
export function recordVehicleUsage(
  vehicle,
  { odometer = vehicle.odometer, hourmeter = vehicle.hourmeter, recordedAt = new Date().toISOString() } = {},
) {
  const o = meter(odometer, 'Odometer'),
    h = meter(hourmeter, 'Hourmeter');
  if (o < vehicle.odometer || h < vehicle.hourmeter) throw new Error('Vehicle usage meters cannot go backwards.');
  return Object.freeze({ ...vehicle, odometer: o, hourmeter: h, lastReadingAt: new Date(recordedAt).toISOString() });
}
export function fleetMaintenanceState(vehicle, plan) {
  if (plan.assetId !== vehicle.assetId) throw new Error('Maintenance plan belongs to another asset.');
  if (!['odometer', 'hourmeter'].includes(plan.trigger.metric)) return maintenanceDueState(plan);
  const value = plan.trigger.metric === 'odometer' ? vehicle.odometer : vehicle.hourmeter;
  return maintenanceDueState(
    recordMaintenanceReading(plan, { value, recordedAt: vehicle.lastReadingAt ?? new Date().toISOString() }),
  );
}
export * from './catalog.js';
export * from './operations.js';
export * from './finance.js';
export * from './inventory.js';
export * from './documents.js';
export * from './security.js';
export * from './ui.js';
export * from './presentation.js';
