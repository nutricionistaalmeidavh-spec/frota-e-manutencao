import { createServer, request } from 'node:http';
import { randomBytes, timingSafeEqual, randomUUID } from 'node:crypto';
import { readFile, writeFile, rename, rm, access } from 'node:fs/promises';
import { join } from 'node:path';

const methods = ['describe', 'authState', 'bootstrap', 'recover', 'login', 'validate', 'logout', 'load', 'action'];
const descriptor = 'service-endpoint.json',
  marker = 'service-managed.json';
const maxBody = 24 * 1024 * 1024,
  maxResponse = 64 * 1024 * 1024;
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const exists = async (path) =>
  access(path).then(
    () => true,
    (e) => {
      if (e.code === 'ENOENT') return false;
      throw e;
    },
  );
const equal = (a, b) =>
  typeof a === 'string' &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
async function readBody(req, max) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw Error('Mensagem excede o limite.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
const reply = (res, status, body) => {
  res.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(body));
};
export async function publishLocalService({
  dataDir,
  backend,
  control,
  license,
  storage,
  version = null,
  maintenance = false,
}) {
  const token = randomBytes(32).toString('base64url');
  const path = join(dataDir, descriptor);
  const server = createServer(async (req, res) => {
    if (!equal(req.headers.authorization, 'Bearer ' + token)) {
      req.resume();
      return reply(res, 401, { error: 'Acesso local não autorizado.' });
    }
    if (req.method !== 'POST' || req.url !== '/rpc' || req.headers['content-type'] !== 'application/json') {
      req.resume();
      return reply(res, 400, { error: 'Requisição inválida.' });
    }
    try {
      const { method, params } = await readBody(req, maxBody);
      let result;
      if (method === 'ping') result = { required: license.required, version, maintenance };
      else if (maintenance) throw Error('Atualização coordenada em andamento.');
      else if (method === 'license.status') result = await license.status();
      else if (method === 'license.activate') result = await license.activate(params);
      else if (method === 'control') result = await control(params);
      else if (methods.includes(method)) result = await backend[method](params, 'desktop');
      else throw Error('Operação local não permitida.');
      reply(res, 200, { result });
    } catch (e) {
      reply(res, 400, { error: e.message || 'Falha na operação local.' });
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    const credentials = storage ? { protectedToken: storage.encryptString(token).toString('base64') } : { token };
    await writeFile(
      temp,
      JSON.stringify({ port: server.address().port, required: license.required, version, maintenance, ...credentials }),
      { mode: 0o600, flag: 'wx' },
    );
    await rename(temp, path);
  } catch (e) {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await rm(temp, { force: true });
    throw e;
  }
  return async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await rm(path, { force: true });
  };
}
export async function connectLocalService(
  dataDir,
  { required = false, storage, version = null, requireProtected = false } = {},
) {
  const path = join(dataDir, descriptor);
  if (!(await exists(path))) {
    if (await exists(join(dataDir, marker)))
      throw Error('Serviço permanente configurado, mas indisponível. Inicie o serviço antes de abrir o Frota.');
    return null;
  }
  let raw, endpoint;
  async function discover() {
    const value = await readFile(path, 'utf8').catch(() => {
      throw Error('Serviço permanente indisponível. Inicie o serviço.');
    });
    if (value !== raw) {
      const d = JSON.parse(value);
      if (d.maintenance) throw Error('Atualização coordenada em andamento.');
      if (d.required !== required) throw Error('A edição do serviço não corresponde à edição do desktop.');
      if (version && d.version !== version)
        throw Error('Versões diferentes do desktop e serviço. Atualize os dois antes de conectar.');
      if (!Number.isInteger(d.port) || d.port < 1 || d.port > 65535) throw Error('Porta do serviço inválida.');
      if (requireProtected && !d.protectedToken) throw Error('Canal local sem proteção de credencial.');
      const token = d.protectedToken ? storage?.decryptString(Buffer.from(d.protectedToken, 'base64')) : d.token;
      if (!tokenFormat.test(token ?? '')) throw Error('Credencial local inválida.');
      raw = value;
      endpoint = { port: d.port, token };
    }
    return endpoint;
  }
  async function call(method, params) {
    const { port, token } = await discover();
    const body = Buffer.from(JSON.stringify({ method, params }));
    if (body.length > maxBody) throw Error('Mensagem excede o limite.');
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path: '/rpc',
          method: 'POST',
          headers: {
            authorization: 'Bearer ' + token,
            'content-type': 'application/json',
            'content-length': body.length,
          },
        },
        async (res) => {
          try {
            const b = await readBody(res, maxResponse);
            if (res.statusCode !== 200) throw Error(b.error || 'Operação recusada.');
            resolve(b.result);
          } catch (e) {
            reject(e);
          }
        },
      );
      req.setTimeout(180000, () =>
        req.destroy(Error('Tempo de resposta do serviço excedido; confira a operação antes de repetir.')),
      );
      req.once('error', reject);
      req.end(body);
    });
  }
  const status = await call('ping');
  if (status.required !== required || (version && status.version !== version))
    throw Error('Versão ou edição incompatível.');
  return Object.freeze({
    backend: Object.freeze(Object.fromEntries(methods.map((m) => [m, (p) => call(m, p)]))),
    control: (name, params) => call('control', { name, ...params }),
    license: { required, status: () => call('license.status'), activate: (input) => call('license.activate', input) },
  });
}
