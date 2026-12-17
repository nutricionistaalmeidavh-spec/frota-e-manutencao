import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { ports } from '../src/hardware.js';

export function listening(port) {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    const finish = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket
      .once('connect', () => finish(true))
      .once('error', () => finish(false))
      .setTimeout(1500, () => finish(false));
  });
}
export function classifyIPv4(ip) {
  if (typeof ip !== 'string' || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return 'invalid';
  const [a, b, c, d] = ip.split('.').map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return 'invalid';
  if (a === 100 && b >= 64 && b <= 127) return 'cgnat';
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private';
  if (a === 0 || a === 127 || a >= 224 || (a === 169 && b === 254)) return 'non-routable';
  return 'public-candidate';
}
export async function diagnostics(api, relay) {
  const status = await api.status();
  const devices = status.online ? await api.devices() : [];
  const positions = status.online ? await api.positions() : [];
  const registered = new Set(devices.filter((d) => !d.disabled).map((d) => d.id));
  const interfaces = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    (list ?? [])
      .filter((i) => i.family === 'IPv4' && !i.internal)
      .map((i) => ({ name, address: i.address, kind: classifyIPv4(i.address) })),
  );
  return {
    interfaces,
    pending: devices.filter((d) => !d.disabled && !positions.some((p) => p.deviceId === d.id && p.valid)).length,
    online: status.online,
    relay: relay.status(),
    protocols: await Promise.all(
      Object.entries(ports).map(async ([protocol, port]) => ({
        protocol,
        port,
        listening: await listening(port),
        received: positions.filter((p) => p.valid && p.protocol === protocol && registered.has(p.deviceId)).length,
      })),
    ),
  };
}
