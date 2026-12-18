import { isIPv4 } from 'node:net';
import { validateRelay } from './private-gps.mjs';
import { ports } from '../src/hardware.js';

const key = (value) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(value) || Buffer.from(value, 'base64').length !== 32)
    throw Error('Chave pública WireGuard inválida.');
  return value;
};

const number = (address) => address.split('.').reduce((n, x) => n * 256 + Number(x), 0);
export function vpnPlan(input) {
  const { address, peer } = validateRelay(input);
  const a = number(address),
    b = number(peer);
  if (Math.floor(a / 4) !== Math.floor(b / 4) || a % 4 === 0 || a % 4 === 3 || b % 4 === 0 || b % 4 === 3)
    throw Error('Use dois IPs privados utilizáveis da mesma rede /30.');
  const listenPort = Number(input.listenPort ?? 51820);
  if (
    !Number.isInteger(listenPort) ||
    listenPort < 1024 ||
    listenPort > 65535 ||
    Object.values(ports).includes(listenPort)
  )
    throw Error('Porta UDP inválida.');
  const endpoint = String(input.endpoint ?? '').trim();
  if (
    !endpoint ||
    !(
      isIPv4(endpoint) ||
      /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(endpoint)
    )
  )
    throw Error('Informe hostname público ou IPv4 do servidor.');
  return { address, peer, listenPort, endpoint, peerPublicKey: key(input.peerPublicKey) };
}
export function peerConfiguration(input, serverPublicKey) {
  const p = vpnPlan(input);
  return [
    '[Interface]',
    'PrivateKey = <CHAVE_PRIVADA_DO_PEER_JA_CRIADA>',
    'Address = ' + p.peer + '/30',
    '',
    '[Peer]',
    'PublicKey = ' + key(serverPublicKey),
    'Endpoint = ' + p.endpoint + ':' + p.listenPort,
    'AllowedIPs = ' + p.address + '/32',
    'PersistentKeepalive = 25',
    '',
  ].join('\n');
}
