import React, { useState } from 'react';

const blank = { name: '', latitude: '', longitude: '', radius: '150' };
export function TrackingFences({ geofences, admin, linked, asset, online, busy, run, call, setNotice }) {
  const [fence, setFence] = useState(blank);
  return (
    <>
      <h3>Cercas virtuais</h3>
      {geofences?.map((f) => (
        <p key={f.id}>
          {f.name} · {f.assetId} · {f.radius} m
        </p>
      ))}
      {admin && linked?.active && (
        <form
          className="tracking-fields"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await call('geofence', { ...fence, assetId: asset });
              setFence(blank);
              setNotice('Cerca criada.');
            });
          }}
        >
          {[
            ['name', 'Nome'],
            ['latitude', 'Latitude'],
            ['longitude', 'Longitude'],
            ['radius', 'Raio (m)'],
          ].map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                required
                type={key === 'name' ? 'text' : 'number'}
                step={key === 'radius' ? '1' : 'any'}
                value={fence[key]}
                onChange={(e) => setFence((f) => ({ ...f, [key]: e.target.value }))}
              />
            </label>
          ))}
          <button
            type="button"
            className="secondary"
            disabled={!linked.position}
            onClick={() =>
              setFence((f) => ({
                ...f,
                latitude: String(linked.position.latitude),
                longitude: String(linked.position.longitude),
              }))
            }
          >
            Usar posição atual
          </button>
          <button className="primary" disabled={busy || !online}>
            Criar cerca
          </button>
        </form>
      )}
    </>
  );
}
