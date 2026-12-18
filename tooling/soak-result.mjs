export function evaluateSoak(result, { minutes, devices, intervalSeconds }) {
  const reasons = [];
  if (
    result.devices !== devices ||
    result.minutes !== minutes ||
    !Number.isFinite(result.elapsedMs) ||
    result.elapsedMs < minutes * 60000
  )
    reasons.push('Duração/carga incompleta');
  if (result.positioned !== devices) reasons.push('Nem todos os dispositivos tiveram posição');
  const sent = result.generated?.sent,
    failed = result.generated?.failed;
  if (
    !Number.isSafeInteger(sent) ||
    !Number.isSafeInteger(failed) ||
    sent < Math.max(devices, Math.floor(((devices * minutes * 60) / intervalSeconds) * 0.8)) ||
    failed / (sent + failed) > 0.01
  )
    reasons.push('Ingestão abaixo do mínimo ou falhas acima de 1%');
  for (const value of [result.trackingLoadMs?.p95, result.overviewLoadMs?.p95])
    if (!Number.isFinite(value) || value > 2000) reasons.push('p95 de consultas acima de 2 segundos ou ausente');
  if (
    !Number.isFinite(result.positionAgeSeconds?.p95) ||
    result.positionAgeSeconds.p95 > Math.max(60, intervalSeconds * 3)
  )
    reasons.push('Posições atrasadas ou ausentes');
  if (!Array.isArray(result.errors) || result.errors.length) reasons.push('Falhas de supervisão');
  if (!Number.isFinite(result.peakRssMb) || result.peakRssMb > 2048)
    reasons.push('Memória acima de 2 GB ou sem medição');
  return { passed: !reasons.length, reasons };
}
