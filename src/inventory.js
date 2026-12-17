import { createProductInventoryService } from '../shared/core.mjs';
export const createInventoryService = (p) => createProductInventoryService(p, { namespace: 'fleet-maintenance:fleet' });
export const receiveFleetMaterial = (s, input) => s.apply({ ...input, kind: 'in' });
export const consumeFleetMaterial = (s, input) => s.apply({ ...input, kind: 'out' });
export const reserveFleetMaterial = (s, sku, quantity, meta) => s.reserve(sku, quantity, meta);
