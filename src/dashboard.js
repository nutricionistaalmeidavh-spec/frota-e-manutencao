import { vehicleEconomics } from './analytics.js';
export const TRACKING_POLL_MS = 5000;
export function monthlyVehicleResults({ vehicles = [], entries = [], now = new Date() } = {}) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year').value),
    month = Number(parts.find((p) => p.type === 'month').value);
  const period = year + '-' + String(month).padStart(2, '0');
  const end = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const active = vehicles.filter((v) => !v.archivedAt),
    byId = new Map(active.map((v) => [v.assetId, v]));
  return {
    period,
    rows: vehicleEconomics({ vehicles: active, entries, from: period + '-01', to: period + '-' + end }).map((v) => ({
      ...v,
      plate: byId.get(v.assetId)?.plate ?? v.assetId,
    })),
  };
}
export function trackingSummary(data) {
  if (!data) return { count: null, label: 'Consultando…' };
  if (!data.status?.configured && !data.status?.online) return { count: null, label: 'Rastreamento não configurado' };
  if (!data.status?.online || data.error) return { count: null, label: 'Servidor indisponível' };
  const linked = (data.rows ?? []).map((r) => r.payload).filter((p) => p.active);
  return {
    count: linked.filter((p) => ['offline', 'missing'].includes(p.state)).length,
    label: linked.length ? 'Dispositivos vinculados: ' + linked.length : 'Nenhum dispositivo vinculado',
  };
}
