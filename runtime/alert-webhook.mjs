import { createHmac } from 'node:crypto';
export function optionalAlertWebhook(env = process.env, fetchImpl = fetch) {
  if (!env.FROTA_ALERT_WEBHOOK_URL) return null;
  const url = new URL(env.FROTA_ALERT_WEBHOOK_URL);
  if (
    url.username ||
    url.password ||
    url.hash ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
  )
    throw Error('Webhook deve usar HTTPS ou loopback HTTP.');
  return async (alert) => {
    if (alert.severity !== 'critical' || alert.ack) return;
    const body = JSON.stringify({
      id: alert.id,
      assetId: alert.assetId,
      at: alert.at,
      alert: alert.alert,
      severity: alert.severity,
    });
    const headers = { 'content-type': 'application/json', 'idempotency-key': alert.id };
    if (env.FROTA_ALERT_WEBHOOK_SECRET)
      headers['x-frota-signature'] = createHmac('sha256', env.FROTA_ALERT_WEBHOOK_SECRET).update(body).digest('hex');
    const response = await fetchImpl(url, {
      method: 'POST',
      body,
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw Error('Webhook recusou o alerta.');
  };
}
