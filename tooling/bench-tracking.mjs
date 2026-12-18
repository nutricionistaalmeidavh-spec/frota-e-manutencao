// Carga de rastreadores simulados contra um Traccar local de laboratório. Não envia comandos a veículos.
//
//   GPS_TEST_TOKEN=... node tooling/bench-tracking.mjs --devices 1000 --minutes 10 --interval 30 --guarded 10
//
// Metade usa Teltonika por TCP (5027) com conexão permanente, metade OsmAnd por HTTP (5055).
// Cria veículos e vínculos (--guarded: % sob vigilância) em um banco temporário e imprime um resumo em JSON.
import { fork } from 'node:child_process';
import { connect } from 'node:net';
import { mkdtemp, rm, stat, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const option = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? fallback : Number(process.argv[i + 1]);
};
const devices = option('devices', 1000),
  minutes = option('minutes', 10),
  interval = option('interval', 30) * 1000,
  guarded = option('guarded', 10);
const token = process.env.GPS_TEST_TOKEN;
if (
  !Number.isFinite(interval) ||
  !Number.isFinite(guarded) ||
  !Number.isInteger(devices) ||
  devices < 1 ||
  devices > 10000 ||
  !Number.isFinite(minutes) ||
  minutes <= 0 ||
  minutes > 4320 ||
  interval < 1000 ||
  interval > 3600000 ||
  guarded < 0 ||
  guarded > 100
)
  throw Error('Parâmetros de carga inválidos.');
const reportIndex = process.argv.indexOf('--report');
const reportFile = reportIndex < 0 ? null : process.argv[reportIndex + 1];
if (reportIndex >= 0 && !reportFile) throw Error('Informe caminho para o relatório.');
function reservoir(cap = 20000) {
  const samples = [];
  let count = 0;
  return {
    samples,
    get count() {
      return count;
    },
    push(value) {
      count++;
      if (samples.length < cap) samples.push(value);
      else {
        const at = Math.floor(Math.random() * count);
        if (at < cap) samples[at] = value;
      }
    },
  };
}

const u16 = (n) => Buffer.from([n >> 8, n & 255]);
function crc16(bytes) {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b;
    for (let j = 0; j < 8; j++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc;
}
function codec8(latitude, longitude, speed) {
  const record = Buffer.alloc(24);
  record.writeBigUInt64BE(BigInt(Date.now()));
  record.writeInt32BE(Math.round(longitude * 1e7), 9);
  record.writeInt32BE(Math.round(latitude * 1e7), 13);
  record[21] = 10;
  record.writeUInt16BE(speed, 22);
  const body = Buffer.concat([Buffer.from([8, 1]), record, Buffer.from([0, 2, 2, 239, 1, 240, 1, 0, 0, 0, 1])]);
  return Buffer.concat([Buffer.alloc(6), u16(body.length), body, Buffer.alloc(2), u16(crc16(body))]);
}
function imei(n) {
  const base = '35' + String(n).padStart(12, '0');
  const sum = [...base].reduce((total, digit, i) => {
    const value = Number(digit) * (1 + (i % 2));
    return total + (value % 10) + Math.floor(value / 10);
  }, 0);
  return base + ((10 - (sum % 10)) % 10);
}
const isTeltonika = (n) => n % 2 === 0;

// Gerador em processo separado, para não disputar o laço de eventos que está sendo medido.
async function generate() {
  let sent = 0,
    failed = 0;
  const sockets = new Map();
  function exchange(socket, packet, length) {
    return new Promise((resolve, reject) => {
      let data = Buffer.alloc(0);
      const done = (error, result) => {
        clearTimeout(timer);
        socket.off('data', receive);
        socket.off('error', fail);
        socket.off('close', close);
        if (error) {
          socket.destroy();
          reject(error);
        } else resolve(result);
      };
      const receive = (bytes) => {
        data = Buffer.concat([data, bytes]);
        if (data.length >= length) done(null, data.subarray(0, length));
      };
      const fail = () => done(Error('GPS socket falhou.'));
      const close = () => done(Error('GPS fechou conexão.'));
      const timer = setTimeout(() => done(Error('GPS não confirmou recepção.')), 5000);
      socket.on('data', receive).once('error', fail).once('close', close);
      socket.write(packet);
    });
  }
  const open = async (n) => {
    const socket = connect(5027, '127.0.0.1');
    socket.on('error', () => {});
    socket.on('close', () => {
      if (sockets.get(n) === socket) sockets.delete(n);
    });
    const ack = await exchange(socket, Buffer.concat([u16(15), Buffer.from(imei(n))]), 1);
    if (ack[0] !== 1) {
      socket.destroy();
      throw Error('IMEI rejeitado.');
    }
    sockets.set(n, socket);
  };
  const send = async (n, round) => {
    const latitude = -21.17 + Math.sin(n + round / 20) * 0.2,
      longitude = -47.81 + Math.cos(n + round / 20) * 0.2,
      speed = 40 + (n % 40);
    try {
      if (isTeltonika(n)) {
        if (!sockets.has(n)) await open(n);
        if (!sockets.get(n)) throw Error('sem conexão');
        const ack = await exchange(sockets.get(n), codec8(latitude, longitude, speed), 4);
        if (ack.readUInt32BE(0) !== 1) throw Error('Posição rejeitada.');
      } else {
        const query = new URLSearchParams({
          id: imei(n),
          lat: latitude,
          lon: longitude,
          speed: speed / 1.852,
          timestamp: Math.floor(Date.now() / 1000),
          batt: 80,
        });
        const result = await fetch('http://127.0.0.1:5055/?' + query, {
          method: 'POST',
          signal: AbortSignal.timeout(5000),
        });
        if (!result.ok) throw Error('HTTP ' + result.status);
      }
      sent++;
    } catch {
      failed++;
    }
  };
  const run = async (n) => {
    await wait((n / devices) * interval);
    for (let round = 0; ; round++) {
      const started = performance.now();
      await send(n, round);
      await wait(Math.max(0, interval - (performance.now() - started)));
    }
  };
  for (let n = 0; n < devices; n++) void run(n);
  process.on('message', () => process.send({ sent, failed, connections: sockets.size }));
}

const summary = (values) => {
  const sorted = [...values].sort((a, b) => a - b),
    at = (q) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] * 10) / 10;
  return {
    n: sorted.length,
    p50: sorted.length ? at(0.5) : null,
    p95: sorted.length ? at(0.95) : null,
    max: sorted.length ? at(1) : null,
  };
};
async function measure() {
  if (!token || process.env.FROTA_SOAK_DISPOSABLE !== 'confirmed')
    throw Error('Use exclusivamente o executor de laboratório descartável.');
  const { createStandaloneHost } = await import('../runtime/host.mjs');
  const { createTraccarClient } = await import('../runtime/traccar-client.mjs');
  const { supervise } = await import('../runtime/supervisor.mjs');
  const getConfig = async () => ({ token });
  const api = createTraccarClient({ getConfig });
  if (!(await api.status()).online) throw Error('Traccar de laboratório fora do ar.');
  if ((await api.devices()).length)
    throw Error('Banco de GPS já possui dispositivos; o laboratório precisa estar vazio.');
  const dataDir = await mkdtemp(join(tmpdir(), 'frota-bench-')),
    file = join(dataDir, 'artisys-frota-manutencao.sqlite');
  const host = await createStandaloneHost({ dataDir, trackingApi: api });
  let generator, stop;
  try {
    const now = new Date().toISOString();
    for (let n = 0; n < devices; n++) {
      const assetId = 'V' + String(n).padStart(4, '0'),
        uniqueId = imei(n);
      const deviceId = (await api.createDevice({ name: assetId, uniqueId })).id;
      await host.persistence.putRecord('fleet.vehicles', assetId, {
        assetId,
        plate: 'TST' + String(n).padStart(4, '0'),
        odometer: 0,
        hourmeter: 0,
      });
      await host.persistence.putRecord('tracking.links', assetId, {
        assetId,
        deviceId,
        active: true,
        linkedAt: now,
        guardedAt: (n * 37) % 100 < guarded ? now : null,
        timeoutMinutes: 3,
        ...(isTeltonika(n) ? { hardware: { manufacturer: 'Teltonika', model: 'FMB920', protocol: 'teltonika' } } : {}),
      });
    }
    console.error(
      devices + ' rastreadores vinculados, ' + guarded + '% sob vigilância. Enviando por ' + minutes + ' min…',
    );
    generator = fork(fileURLToPath(import.meta.url), [...process.argv.slice(2), '--generate']);
    const counters = () =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Gerador não respondeu.')), 5000);
        generator.once('message', (m) => {
          clearTimeout(timer);
          resolve(m);
        });
        generator.send('status', (e) => {
          if (e) {
            clearTimeout(timer);
            reject(e);
          }
        });
      });
    await wait(interval + 5000);

    const errors = new Set(),
      sizeBefore = (await stat(file)).size;
    stop = supervise(host, join(dataDir, 'backups'), () => {}, getConfig, {
      onError: (message) => {
        if (errors.size < 100) errors.add(message);
      },
    });
    const delay = monitorEventLoopDelay({ resolution: 10 });
    delay.enable();
    const cpuBefore = process.cpuUsage(),
      startedAt = performance.now();
    const tracking = reservoir(),
      overview = reservoir(),
      age = reservoir();
    let peakRss = 0,
      lastReport = -Infinity;
    let last;
    while (performance.now() - startedAt < minutes * 60000) {
      let start = performance.now();
      last = await host.presentation.load('tracking');
      tracking.push(performance.now() - start);
      start = performance.now();
      await host.presentation.load('overview');
      overview.push(performance.now() - start);
      for (const { payload } of last.rows)
        if (payload.position) age.push((Date.now() - Date.parse(payload.position.fixTime)) / 1000);
      peakRss = Math.max(peakRss, process.memoryUsage().rss);
      if (reportFile && performance.now() - lastReport > 60000) {
        lastReport = performance.now();
        await appendFile(
          reportFile,
          JSON.stringify({
            at: new Date().toISOString(),
            elapsedMs: performance.now() - startedAt,
            trackingLoadMs: summary(tracking.samples),
            overviewLoadMs: summary(overview.samples),
            positionAgeSeconds: summary(age.samples),
            rssMb: process.memoryUsage().rss / 1e6,
            databaseBytes: (await stat(file)).size,
          }) + '\n',
        );
      }
      await wait(5000);
    }
    delay.disable();
    const elapsed = performance.now() - startedAt,
      cpu = process.cpuUsage(cpuBefore),
      generated = await counters();
    stop();
    stop = null;
    const states = Object.groupBy(last.rows, (r) => r.payload.state);
    console.log(
      JSON.stringify(
        {
          devices,
          guardedPercent: guarded,
          minutes,
          elapsedMs: elapsed,
          positioned: last.rows.filter((r) => r.payload.position).length,
          intervalSeconds: interval / 1000,
          generated,
          trackingLoadMs: { ...summary(tracking.samples), observations: tracking.count },
          overviewLoadMs: { ...summary(overview.samples), observations: overview.count },
          positionAgeSeconds: { ...summary(age.samples), observations: age.count },
          eventLoopDelayMs: { p50: delay.percentile(50) / 1e6, p99: delay.percentile(99) / 1e6, max: delay.max / 1e6 },
          cpuPercent: Math.round(((cpu.user + cpu.system) / 1000 / elapsed) * 100),
          rssMb: Math.round(process.memoryUsage().rss / 1e6),
          peakRssMb: Math.round(peakRss / 1e6),
          payloadKb: Math.round(JSON.stringify(last).length / 1024),
          databaseGrowthKb: Math.round(((await stat(file)).size - sizeBefore) / 1024),
          states: Object.fromEntries(Object.entries(states).map(([state, rows]) => [state, rows.length])),
          alerts: last.alertHistory.length,
          errors: [...errors].slice(0, 10),
        },
        null,
        2,
      ),
    );
  } finally {
    stop?.();
    generator?.kill();
    await host.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}
await (process.argv.includes('--generate') ? generate() : measure());
