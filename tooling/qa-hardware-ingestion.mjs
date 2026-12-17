// Synthetic telemetry against an isolated local Traccar CI instance. No control commands.
import { connect } from 'node:net';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { createTraccarClient } from '../runtime/traccar-client.mjs';

const api = createTraccarClient({ getConfig: async () => ({ token: process.env.GPS_TEST_TOKEN }) });
function crc(bytes, initial, polynomial) {
  let result = initial;
  for (const b of bytes) {
    result ^= b;
    for (let j = 0; j < 8; j++) result = result & 1 ? (result >>> 1) ^ polynomial : result >>> 1;
  }
  return result;
}
function u16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(n);
  return b;
}
function gt06(type, data, serial) {
  const frame = Buffer.concat([Buffer.from([data.length + 5, type]), data, u16(serial)]);
  return Buffer.concat([Buffer.from([120, 120]), frame, u16(crc(frame, 65535, 0x8408) ^ 65535), Buffer.from([13, 10])]);
}
function position() {
  const d = new Date();
  const bytes = Buffer.alloc(18);
  bytes.set([
    d.getUTCFullYear() - 2000,
    d.getUTCMonth() + 1,
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds(),
    0xca,
  ]);
  bytes.writeUInt32BE(21 * 1800000, 7);
  bytes.writeUInt32BE(47 * 1800000, 11);
  bytes.writeUInt16BE(0x1800, 16);
  return gt06(0x12, Buffer.concat([bytes, Buffer.from([1, 212, 1, 0, 4, 0, 0, 5])]), 2);
}
function codec8() {
  const record = Buffer.alloc(24);
  record.writeBigUInt64BE(BigInt(Date.now()));
  record.writeInt32BE(-470000000, 9);
  record.writeInt32BE(-210000000, 13);
  record[21] = 10;
  const body = Buffer.concat([Buffer.from([8, 1]), record, Buffer.from([0, 2, 2, 239, 0, 240, 0, 0, 0, 0, 1])]);
  return Buffer.concat([Buffer.alloc(6), u16(body.length), body, Buffer.alloc(2), u16(crc(body, 0, 0xa001))]);
}
for (const [protocol, imei, port] of [
  ['gt06', '490154203237518', 5023],
  ['teltonika', '356938035643809', 5027],
]) {
  const device = await api.createDevice({ name: 'CI-' + protocol, uniqueId: imei });
  const socket = connect(port, '127.0.0.1');
  try {
    await once(socket, 'connect');
    const ack = once(socket, 'data', { signal: AbortSignal.timeout(10000) });
    socket.write(
      protocol === 'gt06' ? gt06(1, Buffer.from('0' + imei, 'hex'), 1) : Buffer.concat([u16(15), Buffer.from(imei)]),
    );
    await ack;
    socket.write(protocol === 'gt06' ? position() : codec8());
    let point;
    for (let i = 0; i < 25 && !point; i++) {
      await wait(500);
      point = (await api.positions()).find((p) => p.deviceId === device.id && p.protocol === protocol);
    }
    assert.ok(point?.valid, protocol + ' missing valid position');
    assert.equal(Math.abs(point.latitude), 21);
    assert.equal(Math.abs(point.longitude), 47);
    console.log('OK', protocol);
  } finally {
    socket.destroy();
  }
}
