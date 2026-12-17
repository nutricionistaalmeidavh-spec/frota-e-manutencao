const local = 'http://127.0.0.1:8082/api';
export function validateTrackingConfig(input = {}) {
  const apiUrl = String(input.apiUrl ?? local).replace(/\/$/, '');
  if (apiUrl !== local) throw Error('A API Traccar deve ser local (127.0.0.1:8082).');
  const token = String(input.token ?? '').trim();
  if (!token || token.length > 8192 || /[\r\n]/.test(token)) throw Error('Informe um token válido do Traccar.');
  let publicUrl = '';
  if (input.publicUrl) {
    const u = new URL(input.publicUrl);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || u.pathname !== '/' || u.port)
      throw Error('Informe uma URL HTTPS pública sem caminho ou credenciais.');
    publicUrl = u.origin;
  }
  return { apiUrl, token, publicUrl };
}
export function createTraccarClient({ getConfig, fetchImpl = fetch, configure, serviceControl, approveStarter }) {
  async function request(path, { method = 'GET', body, params, timeout = 12000 } = {}) {
    const c = validateTrackingConfig(await getConfig());
    const url = new URL(c.apiUrl + path);
    for (const [k, v] of Object.entries(params ?? {}))
      for (const item of Array.isArray(v) ? v : [v]) if (item != null) url.searchParams.append(k, String(item));
    let result;
    try {
      result = await fetchImpl(url, {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
        headers: {
          Authorization: 'Bearer ' + c.token,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw Error('Servidor Traccar indisponível. Confira o serviço local.');
    }
    if (!result.ok) throw Error('Traccar recusou a operação (HTTP ' + result.status + ').');
    if (path === '/commands/send' && result.status !== 200) throw Error('Entrega imediata não confirmada.');
    if (result.status === 204) return null;
    const text = await result.text();
    return text.trim() ? JSON.parse(text) : null;
  }
  const id = (n) => {
    if (!Number.isSafeInteger(Number(n)) || Number(n) <= 0) throw Error('Dispositivo inválido.');
    return Number(n);
  };
  const report = (kind, deviceId, range) =>
    request('/reports/' + kind, { params: { deviceId: id(deviceId), from: range.from, to: range.to } });
  const tickets = new WeakMap();
  return Object.freeze({
    async checkAccess() {
      // Traccar 6.18.1 resolves the session from its cookie or token parameter.
      // Use only the pinned loopback endpoint, never a public URL.
      const user = await request('/session', { params: { token: validateTrackingConfig(await getConfig()).token } });
      if (!user || user.administrator !== false || user.limitCommands !== true)
        throw Error('Use uma conta GPS sem administração e com comandos limitados.');
    },
    async prepareStarter({ deviceId, identity, mode }) {
      const type = mode === 'inhibit' ? 'engineStop' : mode === 'release' ? 'engineResume' : null;
      if (!type || !approveStarter) throw Error('Aprovação local obrigatória.');
      await approveStarter({ deviceId: id(deviceId), identity });
      const server = await request('/server');
      if (server.version !== '6.18.1') throw Error('Versão Traccar fora do perfil validado.');
      const types = await request('/commands/types', { params: { deviceId, textChannel: false } });
      if (!types.some((t) => t.type === type)) throw Error('Comando não suportado pelo dispositivo.');
      const ticket = {};
      tickets.set(ticket, { deviceId, type, expires: Date.now() + 5000 });
      return ticket;
    },
    async sendStarter(ticket) {
      const item = tickets.get(ticket);
      tickets.delete(ticket);
      if (!item || Date.now() >= item.expires) throw Error('Autorização expirada.');
      const { deviceId, type } = item;
      const from = new Date().toISOString();
      const r = await request('/commands/send', {
        method: 'POST',
        body: { deviceId, type, textChannel: false, attributes: { noQueue: true } },
      });
      if (r?.deviceId !== deviceId || r.type !== type) throw Error('Resposta inesperada do Traccar.');
      const deadline = Date.now() + 25000;
      let accepted = false;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const events = await request('/reports/events', {
          params: { deviceId, type: 'commandResult', from, to: new Date().toISOString() },
          timeout: Math.max(1, deadline - Date.now()),
        });
        for (const event of events) {
          if (
            event.deviceId !== deviceId ||
            event.type !== 'commandResult' ||
            Date.parse(event.eventTime) < Date.parse(from)
          )
            continue;
          const message = String(event.attributes?.result ?? '');
          if (/IGNORED|ERROR|FAIL|DENIED/i.test(message)) return { result: 'Recusado pelo equipamento' };
          if (!r.id || event.attributes?.commandId !== r.id) continue;
          if (/DOUT1:(?:ON|OFF|1|0)\b/i.test(message)) accepted = true;
        }
        if (accepted) {
          const points = await request('/positions', {
            params: { deviceId },
            timeout: Math.max(1, deadline - Date.now()),
          });
          if (
            points.some(
              (p) =>
                p.deviceId === deviceId &&
                Date.parse(p.serverTime) > Date.parse(from) &&
                p.attributes?.output1 === (type === 'engineStop'),
            )
          )
            return { result: 'Saída confirmada' };
        }
      }
      return { result: accepted ? 'Aceito · saída não confirmada' : 'Sem resposta correlacionada' };
    },
    async status({ includeDevices = false } = {}) {
      const c = await getConfig();
      const service = await serviceControl?.('status').catch(() => null);
      if (!c?.token) return { configured: false, online: false, service, publicUrl: c?.publicUrl ?? '' };
      try {
        const devices = await request('/devices');
        return {
          ...(includeDevices ? { devices } : {}),
          configured: true,
          online: true,
          service,
          publicUrl: c.publicUrl ?? '',
        };
      } catch {
        return { configured: true, online: false, service, publicUrl: c.publicUrl ?? '' };
      }
    },
    async configure(input) {
      if (!configure) throw Error('Configuração disponível somente no desktop.');
      const c = validateTrackingConfig(input);
      await configure(c);
      return this.status();
    },
    control: async (action) => {
      if (!['start', 'stop', 'status'].includes(action) || !serviceControl)
        throw Error('Gerenciamento disponível somente no Windows.');
      return serviceControl(action);
    },
    devices: () => request('/devices'),
    positions: () => request('/positions'),
    createDevice: (body) => request('/devices', { method: 'POST', body }),
    async updateDevice(deviceId, changes) {
      const old = await request('/devices/' + id(deviceId));
      return request('/devices/' + id(deviceId), { method: 'PUT', body: { ...old, ...changes, id: id(deviceId) } });
    },
    history: (deviceId, range) =>
      request('/positions', { params: { deviceId: id(deviceId), from: range.from, to: range.to, limit: 10000 } }),
    trips: (deviceId, range) => report('trips', deviceId, range),
    stops: (deviceId, range) => report('stops', deviceId, range),
    events: (deviceId, range) =>
      request('/reports/events', {
        params: { deviceId: id(deviceId), from: range.from, to: range.to, type: ['geofenceEnter', 'geofenceExit'] },
      }),
    watchEvents: (deviceIds, range) =>
      request('/reports/events', {
        params: {
          deviceId: deviceIds.map(id),
          ...range,
          type: ['alarm', 'deviceOffline', 'ignitionOn', 'deviceMoving', 'geofenceEnter', 'geofenceExit'],
        },
      }),
    recentEvents: (deviceIds, range) =>
      request('/reports/events', {
        params: {
          deviceId: deviceIds.map(id),
          from: range.from,
          to: range.to,
          type: ['geofenceEnter', 'geofenceExit'],
        },
      }),
    geofences: () => request('/geofences'),
    createGeofence: (body) => request('/geofences', { method: 'POST', body }),
    deleteGeofence: (gid) => request('/geofences/' + id(gid), { method: 'DELETE' }),
    assignGeofence: (deviceId, geofenceId) =>
      request('/permissions', { method: 'POST', body: { deviceId: id(deviceId), geofenceId: id(geofenceId) } }),
  });
}
