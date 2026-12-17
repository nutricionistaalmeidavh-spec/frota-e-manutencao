import { localMidnight } from './analytics.js';
import { createEntityRepository } from '../shared/core.mjs';
const text = (v, l) => {
    if (typeof v !== 'string' || !v.trim()) throw new TypeError(`${l} is required.`);
    return v.trim();
  },
  day = (v, l) => {
    if (!Number.isFinite(Date.parse(v))) throw new TypeError(`${l} must be a valid date.`);
    return new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? localMidnight(v) : v).toISOString();
  },
  money = (v, l) => {
    if (!Number.isSafeInteger(v) || v <= 0) throw new TypeError(`${l} must be positive minor units.`);
    return v;
  };
export function createFleetDriver({
  partyId,
  licenseNumber,
  licenseCategory,
  licenseExpiresAt,
  status = 'active',
} = {}) {
  return Object.freeze({
    partyId: text(partyId, 'Driver party id'),
    licenseNumber: text(licenseNumber, 'License number'),
    licenseCategory: text(licenseCategory, 'License category'),
    licenseExpiresAt: day(licenseExpiresAt, 'License expiry'),
    status,
  });
}
export function createFleetSupplier({ partyId, name = '', categories = [] } = {}) {
  return Object.freeze({
    partyId: text(partyId, 'Supplier party id'),
    name: String(name).trim(),
    categories: Object.freeze([...new Set(categories.map((v) => text(v, 'Supplier category')))]),
  });
}
export function createFleetTire({
  id,
  serialNumber,
  assetId = null,
  position = null,
  status = 'stock',
  installedAt = null,
  odometerAtInstall = null,
} = {}) {
  return Object.freeze({
    id: text(id, 'Tire id'),
    serialNumber: text(serialNumber, 'Tire serial'),
    assetId,
    position,
    status,
    installedAt,
    odometerAtInstall,
  });
}
export function createFleetDocument({ id, assetId, type, number, expiresAt } = {}) {
  return Object.freeze({
    id: text(id, 'Document id'),
    assetId: text(assetId, 'Asset id'),
    type: text(type, 'Document type'),
    number: text(number, 'Document number'),
    expiresAt: day(expiresAt, 'Document expiry'),
  });
}
export function createFleetFueling({
  id,
  assetId,
  liters,
  unitPriceMinor,
  odometer,
  occurredAt,
  supplierPartyId = null,
  driverPartyId = null,
  fuelType = 'diesel',
  fullTank = false,
  receiptRef = null,
  historical = false,
  originalTotalMinor = null,
} = {}) {
  if (!Number.isFinite(liters) || liters <= 0) throw new TypeError('Litros devem ser positivos.');
  if (!(historical && odometer === null) && (!Number.isFinite(odometer) || odometer < 0))
    throw new TypeError('Quilometragem inválida.');
  const price = historical ? Number(unitPriceMinor) : money(unitPriceMinor, 'Unit price');
  if (!Number.isFinite(price) || price <= 0) throw Error('Preço inválido.');
  const totalMinor = historical && originalTotalMinor != null ? originalTotalMinor : Math.round(liters * price);
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) throw new TypeError('Total inválido.');
  if (!['diesel', 'diesel-s10', 'gasoline', 'ethanol', 'other'].includes(fuelType))
    throw new TypeError('Combustível inválido.');
  return Object.freeze({
    id: text(id, 'Fueling id'),
    assetId: text(assetId, 'Asset id'),
    liters,
    unitPriceMinor: price,
    odometer,
    ...(historical ? { historical: true } : {}),
    occurredAt: day(occurredAt, 'Fueling date'),
    supplierPartyId,
    driverPartyId,
    fuelType,
    fullTank: fullTank === true || fullTank === 'yes',
    receiptRef: typeof receiptRef === 'string' ? receiptRef.trim() : null,
    totalMinor,
  });
}
// Fueling records are immutable measurement facts. Project the largest reading
// without a second write (which could fail or duplicate the fact).
export function createFleetRepositories(p) {
  const rawVehicles = createEntityRepository(p, { collection: 'fleet.vehicles', idOf: (v) => v.assetId });
  const fuelings = createEntityRepository(p, { collection: 'fleet.fuelings' });
  const project = (record, max) =>
    record && max > Number(record.payload.odometer ?? 0)
      ? { ...record, payload: { ...record.payload, odometer: max } }
      : record;
  async function fuelMax() {
    const max = new Map();
    for (const { payload: f } of await fuelings.list())
      max.set(f.assetId, Math.max(max.get(f.assetId) ?? 0, Number(f.odometer) || 0));
    for (const { payload: t } of await p.listRecords('freight.orders')) {
      if (t.status === 'completed' && Number.isFinite(t.odometerEnd))
        max.set(t.vehicleAssetId, Math.max(max.get(t.vehicleAssetId) ?? 0, t.odometerEnd));
    }
    return max;
  }
  const vehicles = Object.freeze({
    ...rawVehicles,
    async get(id, o) {
      const record = await rawVehicles.get(id, o);
      return record ? project(record, (await fuelMax()).get(id) ?? 0) : record;
    },
    async list(o) {
      const [records, max] = await Promise.all([rawVehicles.list(o), fuelMax()]);
      return records.map((r) => project(r, max.get(r.payload.assetId) ?? 0));
    },
  });
  return Object.freeze({
    vehicles,
    drivers: createEntityRepository(p, { collection: 'fleet.drivers', idOf: (v) => v.partyId }),
    suppliers: createEntityRepository(p, { collection: 'fleet.suppliers', idOf: (v) => v.partyId }),
    tires: createEntityRepository(p, { collection: 'fleet.tires' }),
    documents: createEntityRepository(p, { collection: 'fleet.documents' }),
    fuelings,
  });
}
