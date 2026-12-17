import { alarmText } from './hardware.js';

export function signalState(link, device, last, now = Date.now()) {
  const age = now - Date.parse(last?.fixTime);
  const contact = Date.parse(device?.lastUpdate);
  const connected = !!(link.active && device?.status === 'online' && !device.disabled);
  const parked =
    connected &&
    last?.ignition === false &&
    last.motion === false &&
    last.speedKmh < 3 &&
    contact <= now &&
    now - contact < 180000;
  const live = connected && age >= 0 && age <= 180000;
  const known = Date.parse(link.lastContact);
  const since = Math.max(Date.parse(link.guardedAt), contact <= now ? contact : 0, known <= now ? known : 0);
  const lost =
    link.active &&
    link.guardedAt &&
    now - since >= (link.timeoutMinutes ?? 3) * 60000 &&
    !(live && !Number.isFinite(contact));
  return {
    live: live && !lost,
    parked: parked && !lost,
    lossAt: lost ? new Date(since + (link.timeoutMinutes ?? 3) * 60000).toISOString() : null,
  };
}

export async function eventBatches(ids, range, fetchBatch) {
  const result = [];
  for (let start = 0; start < ids.length; start += 80) {
    result.push(...(await fetchBatch(ids.slice(start, start + 80), range)));
  }
  return result;
}

const labels = {
  geofenceEnter: 'Entrada em cerca',
  geofenceExit: 'Saída de cerca',
  deviceOffline: 'Perda de conexão',
  ignitionOn: 'Ignição ligada',
  deviceMoving: 'Movimento',
};
export function createWatch(persistence, api) {
  async function remember(link, device) {
    if (!link.guardedAt || !link.active) return link;
    const id = String(link.deviceId),
      collection = 'tracking.contacts';
    let current = await persistence.getRecord(collection, id);
    const last = device?.lastUpdate;
    if (Date.parse(last) <= Date.now() && (!current || Date.parse(last) > Date.parse(current.payload.at) + 15000)) {
      current = await persistence.putRecord(collection, id, { at: last }, { expectedVersion: current?.version ?? 0 });
    }
    return { ...link, lastContact: current?.payload.at };
  }
  const collection = 'tracking.alerts',
    cursor = 'tracking.checkpoints';
  async function record(item) {
    if (await persistence.getRecord(collection, item.id)) return;
    await persistence.putRecord(collection, item.id, item, { expectedVersion: 0 });
  }
  async function sync(rows, online) {
    const active = rows.map((r) => r.payload).filter((r) => r.active);
    for (const p of active) {
      if (p.alert)
        await record({
          id: 'position-' + p.deviceId + '-' + (p.lossAt ?? p.position.id),
          assetId: p.assetId,
          at: p.lossAt ?? p.position.fixTime,
          alert: p.alert,
          deviceId: p.deviceId,
          positionId: p.lossAt ? null : p.position.id,
        });
    }
    if (!online || !active.length || !api.watchEvents) return;
    const devices = new Map(active.map((p) => [p.deviceId, p]));
    const previous = await persistence.getRecord(cursor, 'events');
    const now = Date.now();
    let start = Date.parse(previous?.payload.to) || Math.min(...active.map((p) => Date.parse(p.linkedAt) || now));
    if (start > now) start = now - 60000;
    // Replay overlap on restart and retry the complete window after partial failure.
    for (let i = 0; i < 8 && start < now; i++) {
      const end = Math.min(start + 86400000, now);
      const range = { from: new Date(start - 60000).toISOString(), to: new Date(end).toISOString() };
      const events = await eventBatches([...devices.keys()], range, api.watchEvents);
      for (const e of events) {
        const p = devices.get(e.deviceId);
        if (
          !p ||
          !e.id ||
          !Number.isFinite(Date.parse(e.eventTime)) ||
          Date.parse(e.eventTime) < Date.parse(p.linkedAt)
        )
          continue;
        const alarm = e.type === 'alarm';
        if (
          !alarm &&
          !e.type.startsWith('geofence') &&
          !(p.guardedAt && Date.parse(e.eventTime) >= Date.parse(p.guardedAt))
        )
          continue;
        const alert = alarm ? alarmText(e.attributes?.alarm) || 'Alarme GPS' : labels[e.type];
        if (!alert) continue;
        await record({
          id: 'event-' + e.deviceId + '-' + e.id,
          deviceId: e.deviceId,
          positionId: e.positionId,
          assetId: p.assetId,
          alert,
          type: e.type,
          geofenceId: e.geofenceId,
          eventId: e.id,
          at: new Date(e.eventTime).toISOString(),
        });
      }
      const current = await persistence.getRecord(cursor, 'events');
      if (!current || end - Date.parse(current.payload.to) >= 60000)
        await persistence.putRecord(cursor, 'events', { to: range.to }, { expectedVersion: current?.version ?? 0 });
      start = end;
    }
  }
  let recent = [];
  async function list() {
    const items = (await persistence.listRecords(collection)).map((r) => r.payload);
    recent = items
      .filter((x) => x.type?.startsWith('geofence') && Date.parse(x.at) > Date.now() - 900000)
      .map((x) => ({ id: x.eventId, assetId: x.assetId, geofenceId: x.geofenceId, eventTime: x.at, type: x.type }))
      .sort((a, b) => b.eventTime.localeCompare(a.eventTime));
    const seen = new Set(
      items
        .filter((x) => x.positionId && x.id.startsWith('event-'))
        .map((x) => x.deviceId + '-' + x.positionId + '-' + x.alert),
    );
    return items
      .filter((x) => !x.id.startsWith('position-') || !seen.has(x.deviceId + '-' + x.positionId + '-' + x.alert))
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 100);
  }
  return { sync, list, remember, fences: () => recent };
}
