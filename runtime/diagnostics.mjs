import { connect } from 'node:net';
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
export async function diagnostics(api, relay) {
  const status = await api.status();
  const devices = status.online ? await api.devices() : [];
  const positions = status.online ? await api.positions() : [];
  return {
    online: status.online,
    relay: relay.status(),
    protocols: await Promise.all(
      Object.entries(ports).map(async ([protocol, port]) => ({
        protocol,
        port,
        listening: await listening(port),
        received: positions.filter(
          (p) => p.valid && p.protocol === protocol && devices.some((d) => !d.disabled && d.id === p.deviceId),
        ).length,
      })),
    ),
  };
}
