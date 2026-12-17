import { createPublicKey, verify, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { starterProfile, fingerprint } from '../src/hardware.js';

export async function installationId(dir) {
  const file = join(dir, 'installation.id');
  try {
    await writeFile(file, randomUUID(), { flag: 'wx', mode: 0o600 });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  return (await readFile(file, 'utf8')).trim();
}
export function validateDocument(document, kind, key, installation, now = Date.now()) {
  if (!['license', 'inspection'].includes(kind) || !key) throw Error('Chave pública desta modalidade não configurada.');
  const publicKey = createPublicKey(key);
  const data = Buffer.from(document.data, 'base64');
  if (
    publicKey.asymmetricKeyType !== 'ed25519' ||
    !verify(null, data, publicKey, Buffer.from(document.signature, 'base64'))
  )
    throw Error('Assinatura inválida.');
  const item = JSON.parse(data.toString());
  if (
    item.product !== 'fleet-maintenance' ||
    item.kind !== kind ||
    item.installation !== installation ||
    !item.issuer?.trim() ||
    !item.id?.trim() ||
    !(Date.parse(item.issuedAt) <= now) ||
    ((kind === 'inspection' || item.expiresAt != null) && !(Date.parse(item.expiresAt) > now))
  )
    throw Error('Documento inválido, vencido ou de outra instalação.');
  if (kind === 'license' && !item.holder?.trim()) throw Error('Titular obrigatório.');
  if (
    kind === 'inspection' &&
    (!item.firmware?.trim() ||
      !item.technician?.trim() ||
      !item.vehicleId ||
      !['identity', 'stationary', 'ignition', 'wiring', 'response', 'powerLoss', 'signalLoss', 'manualRelease'].every(
        (k) => item.tests?.[k] === true,
      ))
  )
    throw Error('Laudo incompleto.');
  return item;
}
export async function matchInspection(item, link, device) {
  if (
    !link ||
    !starterProfile(link) ||
    link.identity !== item.imeiSha256 ||
    link.deviceId !== item.deviceId ||
    item.vehicleId !== link.assetId ||
    item.model !== 'FMB920' ||
    link.linkedAt !== item.linkedAt ||
    !(Date.parse(item.issuedAt) >= Date.parse(link.linkedAt)) ||
    device?.id !== link.deviceId ||
    device.disabled ||
    device.attributes?.firmware !== item.firmware ||
    (await fingerprint(device.uniqueId)) !== link.identity
  )
    throw Error('Laudo incompatível com o vínculo, IMEI ou firmware atual.');
}
export function credentials({ installation, persistence, api, keys = {} }) {
  async function check(kind, document) {
    const key =
      keys[kind] ??
      (await readFile(new URL('../electron/' + kind + '-public.pem', import.meta.url), 'utf8').catch(() => null));
    const item = validateDocument(document, kind, key, installation);
    if (kind === 'inspection') {
      const link = await persistence.getRecord('tracking.links', item.vehicleId);
      const device = (await api?.devices())?.find((d) => d.id === item.deviceId);
      await matchInspection(item, link?.payload, device);
    }
    return item;
  }
  const collection = 'settings.signed';
  return {
    async register({ kind, document }, { actor } = {}) {
      if (
        !actor?.roles?.includes('admin') ||
        !['license', 'inspection'].includes(kind) ||
        JSON.stringify(document ?? {}).length > 65536
      )
        throw Error('Documento ou permissão inválida.');
      const item = await check(kind, document);
      const id = kind === 'license' ? kind : 'inspection-' + item.vehicleId;
      const old = await persistence.getRecord(collection, id);
      await persistence.putRecord(
        collection,
        id,
        { kind, document, by: actor.username },
        { expectedVersion: old?.version ?? 0 },
      );
      return { id: item.id };
    },
    async status() {
      const records = [];
      for (const { payload, id } of await persistence.listRecords(collection)) {
        try {
          const item = await check(payload.kind, payload.document);
          records.push({ id, valid: true, name: item.holder ?? item.technician, expiresAt: item.expiresAt });
        } catch {
          records.push({ id, valid: false });
        }
      }
      return { installation, records };
    },
  };
}
