import { createEntityRepository } from '../../shared/core.mjs';
const text = (v, l) => {
  if (typeof v !== 'string' || !v.trim()) throw new TypeError(`${l} is required.`);
  return v.trim();
};
export function createMaintenanceTechnician({ partyId, skills = [] } = {}) {
  return Object.freeze({
    partyId: text(partyId, 'Technician party id'),
    skills: Object.freeze([...new Set(skills.map((v) => text(v, 'Skill')))]),
  });
}
export function createMaintenanceCategory({ id, name, defaultPriority = 'normal' } = {}) {
  return Object.freeze({ id: text(id, 'Category id'), name: text(name, 'Category name'), defaultPriority });
}
export function createMaintenanceRepositories(p) {
  return Object.freeze({
    programs: createEntityRepository(p, { collection: 'maintenance.programs' }),
    plans: createEntityRepository(p, { collection: 'maintenance.plans' }),
    technicians: createEntityRepository(p, { collection: 'maintenance.technicians', idOf: (v) => v.partyId }),
    categories: createEntityRepository(p, { collection: 'maintenance.categories' }),
    workOrders: createEntityRepository(p, { collection: 'maintenance.work-orders' }),
  });
}
