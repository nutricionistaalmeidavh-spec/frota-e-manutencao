import { createServer, connect, isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ports } from '../src/hardware.js';

const privateIp = (address) => isIPv4(address) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address);
export function validateRelay({ address, peer }) {
  if (!privateIp(address) || !privateIp(peer) || address === peer)
    throw Error('Informe IPs privados IPv4 distintos da interface VPN e do remetente.');
  return { address, peer };
}
export function createPrivateGps(dataDir) {
  const file = join(dataDir, 'gps-private.json'),
    servers = new Set(),
    clients = new Set();
  let config = null,
    message = '',
    tail = Promise.resolve();
  function stop() {
    for (const server of servers) server.close();
    for (const socket of clients) socket.destroy();
    servers.clear();
    clients.clear();
    config = null;
  }
  async function start(input) {
    const { address, peer } = validateRelay(input);
    if (
      !Object.values(networkInterfaces())
        .flat()
        .some((x) => x.address === address && !x.internal)
    )
      throw Error('IP privado ausente neste computador. Confira a VPN.');
    stop();
    try {
      for (const port of Object.values(ports)) {
        const server = createServer((socket) => {
          if (socket.remoteAddress !== peer) {
            socket.destroy();
            return;
          }
          clients.add(socket);
          const upstream = connect({ host: '127.0.0.1', port });
          const close = () => {
            clients.delete(socket);
            upstream.destroy();
            socket.destroy();
          };
          socket.on('error', close).on('close', close).setTimeout(600000, close);
          upstream.on('error', close).on('close', close);
          socket.pipe(upstream).pipe(socket);
        });
        server.maxConnections = 1000;
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen({ host: address, port, exclusive: true }, resolve);
        });
        servers.add(server);
      }
      config = { address, peer };
      message = '';
    } catch (e) {
      stop();
      throw e;
    }
  }
  function change(input, restore = false) {
    const next = tail.then(async () => {
      if (!input) {
        await rm(file, { force: true });
        stop();
        message = '';
        return;
      }
      await start(input);
      if (!restore) await writeFile(file, JSON.stringify(config), { mode: 0o600 });
    });
    tail = next.catch((e) => {
      stop();
      message = e.message;
    });
    return next;
  }
  return {
    change,
    stop,
    status: () => ({ config, message, connections: clients.size }),
    async restore() {
      try {
        await change(JSON.parse(await readFile(file, 'utf8')), true);
      } catch (e) {
        if (e.code !== 'ENOENT') message = e.message;
      }
    },
  };
}
