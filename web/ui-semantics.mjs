// Pure presentation semantics. Do not change financial or telemetry source values.
const states = {
  good: ['completed', 'ok', 'active', 'installed', 'settled', 'paid', 'approved', 'moving', 'income', 'available'],
  warn: ['pending', 'upcoming', 'attention', 'stopped', 'open', 'partial', 'planned'],
  danger: ['overdue', 'blocked', 'offline', 'missing', 'unavailable', 'expense', 'expired', 'failed'],
  info: ['authorized', 'in-progress', 'in-transit', 'reserved'],
  neutral: ['draft', 'cancelled', 'inactive', 'removed', 'revoked', 'stock'],
};
export const stateTone = (v) => Object.keys(states).find((t) => states[t].includes(v)) ?? 'neutral';
export const isStateKey = (k) =>
  ['status', 'state', 'due.state', 'due.due', 'inspectionStatus', 'direction', 'active', 'archivedAt'].includes(k);
const result = (v) => (Number(v) > 0 ? 'good' : Number(v) < 0 ? 'danger' : 'neutral');
export function cellTone(k, v, row = {}, screen = '') {
  if (k === 'due.due') return v ? 'danger' : 'good';
  if (k === 'active') return v ? 'good' : 'neutral';
  if (k === 'archivedAt') return v ? 'neutral' : 'good';
  if (isStateKey(k)) return stateTone(v);
  if (v == null || v === '') return 'neutral';
  if (['marginMinor', 'resultMinor', 'commercialMarginMinor'].includes(k)) return result(v);
  if (['revenueMinor', 'commercialRevenueMinor', 'settledMinor'].includes(k))
    return screen === 'payables' && k === 'settledMinor' ? 'danger' : Number(v) > 0 ? 'good' : 'neutral';
  if (['expenseMinor', 'fuelCostMinor', 'totalCostMinor', 'actualCostMinor', 'costMinor'].includes(k))
    return Number(v) > 0 ? 'danger' : 'neutral';
  if (k === 'balanceMinor') return Number(v) > 0 ? (screen === 'payables' ? 'warn' : 'info') : 'neutral';
  if (k === 'amountMinor')
    return row.direction
      ? stateTone(row.direction)
      : screen === 'payables'
        ? 'danger'
        : ['receivables', 'freight-receivables'].includes(screen)
          ? 'info'
          : 'neutral';
  if (k === 'totalMinor' && screen === 'fuelings') return 'danger';
  return 'neutral';
}
export function metricTone(k, v) {
  if (['maintenanceDue', 'expiredDocuments', 'trackingOffline'].includes(k))
    return v == null ? 'neutral' : Number(v) > 0 ? 'danger' : 'good';
  if (['openWorkOrders', 'expiringDocuments', 'maintenanceUpcoming'].includes(k))
    return Number(v) > 0 ? 'warn' : 'neutral';
  return k === 'commercialBalanceMinor' ? (Number(v) > 0 ? 'info' : 'neutral') : cellTone(k, v);
}
export function normalizeBearing(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 360 ? v % 360 : null;
}
export function interpolatePosition(a, b, t) {
  const d = ((b[0] - a[0] + 540) % 360) - 180,
    x = a[0] + d * Math.max(0, Math.min(1, t));
  return [x > 180 ? x - 360 : x < -180 ? x + 360 : x, a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, t))];
}
export function canAnimateFix(prev, next) {
  const a = prev?.position,
    b = next?.position;
  if (
    !a ||
    !b ||
    next.state !== 'moving' ||
    prev.state === 'offline' ||
    prev.state === 'unavailable' ||
    !['moving', 'stopped'].includes(prev.state)
  )
    return false;
  const dt = Date.parse(b.fixTime) - Date.parse(a.fixTime);
  if (!(dt > 0 && dt <= 120000)) return false;
  const dx = ((b.longitude - a.longitude + 540) % 360) - 180,
    dy = b.latitude - a.latitude;
  return Number.isFinite(dx) && Number.isFinite(dy) && Math.hypot(dx, dy) > 0 && Math.hypot(dx, dy) < 0.05;
}

export function moneySign(k, v, row = {}, screen = '') {
  if (!k.endsWith('Minor') || !Number.isFinite(Number(v)) || Number(v) === 0) return '';
  const tone = cellTone(k, v, row, screen);
  if (['marginMinor', 'resultMinor', 'commercialMarginMinor'].includes(k)) return Number(v) > 0 ? '+' : '';
  if (['balanceMinor', 'commercialBalanceMinor'].includes(k)) return '';
  if (tone === 'danger' && Number(v) > 0) return '−';
  if (tone === 'good' && Number(v) > 0) return '+';
  return '';
}
export function criticalRow(row, due, now = Date.now()) {
  return (
    row?.inspectionStatus === 'blocked' ||
    row?.status === 'blocked' ||
    row?.status === 'overdue' ||
    due?.state === 'overdue' ||
    due?.due === true ||
    (!!row?.expiresAt && Number.isFinite(Date.parse(row.expiresAt)) && Date.parse(row.expiresAt) < now) ||
    (!!row?.dueDate && Number(row.balanceMinor) > 0 && Date.parse(row.dueDate) < now)
  );
}
