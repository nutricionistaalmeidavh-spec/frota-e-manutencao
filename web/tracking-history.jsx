import React from 'react';
import { fmtDuration, fmtTime, shortAddress, spot } from './tracking-format.js';

/** Trajeto consultado: resumo, reprodução, deslocamentos, paradas e passagens por cercas. */
export function TrackingHistory({ history, geofences, streets, playback, setPlayback, playing, setPlaying }) {
  return (
    <div>
      {history.order && (
        <p>
          OS: {history.order.id} · Chegada: {fmtTime(history.order.arrival)} · Saída: {fmtTime(history.order.departure)}{' '}
          · Distância estimada: {history.order.estimatedDistanceKm.toFixed(2)} km
        </p>
      )}
      <p>
        {history.points.length} posições · {history.trips.reduce((n, x) => n + x.distanceKm, 0).toFixed(2)} km estimados
        · Em movimento: {fmtDuration(history.trips.reduce((n, x) => n + x.durationMs, 0))} · Paradas:{' '}
        {fmtDuration(history.stops.reduce((n, x) => n + x.durationMs, 0))}
      </p>
      {history.telemetry && (
        <p>
          Condução observada: {fmtDuration(history.telemetry.movingMs)} · Marcha lenta:{' '}
          {fmtDuration(history.telemetry.idleMs)} · Estacionado: {fmtDuration(history.telemetry.parkedMs)} ·
          Indeterminado: {fmtDuration(history.telemetry.unknownMs)}
        </p>
      )}
      {history.truncated && <p role="alert">Limite de posições atingido. Consulte um intervalo menor.</p>}
      {history.points.length > 0 && (
        <>
          <label>
            Reprodução · {fmtTime(history.points[playback]?.fixTime)}
            <input
              type="range"
              min="0"
              max={history.points.length - 1}
              value={playback}
              onChange={(e) => setPlayback(Number(e.target.value))}
            />
          </label>
          <button
            className="secondary"
            onClick={() => {
              if (playback === history.points.length - 1) setPlayback(0);
              setPlaying((v) => !v);
            }}
          >
            {playing ? 'Pausar' : 'Reproduzir'}
          </button>
        </>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Tipo</th>
              <th>Local</th>
              <th>Início</th>
              <th>Fim</th>
              <th>Duração</th>
              <th>Distância</th>
            </tr>
          </thead>
          <tbody>
            {[
              ...history.trips.map((x) => ({ ...x, kind: 'Trajeto' })),
              ...history.stops.map((x) => ({ ...x, kind: 'Parada' })),
            ]
              .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))
              .map((x, i) => (
                <tr key={i}>
                  <td>{x.kind}</td>
                  <td>
                    {x.kind === 'Parada'
                      ? (shortAddress(x.address) ?? streets[spot(x.latitude, x.longitude)] ?? '—')
                      : [shortAddress(x.startAddress), shortAddress(x.endAddress)].filter(Boolean).join(' → ') || '—'}
                  </td>
                  <td>{fmtTime(x.startTime)}</td>
                  <td>{fmtTime(x.endTime)}</td>
                  <td>{fmtDuration(x.durationMs)}</td>
                  <td>{x.distanceKm.toFixed(2)} km</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <h4>Entradas e saídas de cercas</h4>
      {history.events.length ? (
        history.events.map((e, i) => (
          <p key={i}>
            {fmtTime(e.eventTime)} · {e.type === 'geofenceEnter' ? 'Entrada' : 'Saída'} ·{' '}
            {geofences?.find((f) => f.geofenceId === e.geofenceId)?.name ?? e.geofenceId}
          </p>
        ))
      ) : (
        <p>Nenhum evento no período.</p>
      )}
    </div>
  );
}
