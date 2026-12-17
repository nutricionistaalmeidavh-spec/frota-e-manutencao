import React, { memo, useEffect, useMemo, useState } from 'react';
import { paginateRows } from '../src/ux-performance.js';
import { fmtTime, shortAddress, spot, states } from './tracking-format.js';
import { stateTone } from './ui-semantics.mjs';

const PAGE_SIZE = 50;
function Place({ position, place, street }) {
  if (!position) return '—';
  const coordinates = position.latitude.toFixed(5) + ', ' + position.longitude.toFixed(5);
  return (
    <span className="place-cell" title={coordinates}>
      <b>{street ?? place ?? 'Local sem nome'}</b>
      <small>{[street ? place : null, coordinates].filter(Boolean).join(' · ')}</small>
    </span>
  );
}
function batteryLabel(position) {
  if (position?.battery != null) return position.battery + '%';
  return position?.batteryVolts != null ? position.batteryVolts + ' V' : '—';
}
const Row = memo(
  function Row({ payload: p, street, onSelect }) {
    const pos = p.position;
    return (
      <tr onClick={() => onSelect(p.assetId)}>
        <td>
          <button className="secondary">{p.plate}</button>
          {p.guardedAt && p.active && <small> · Vigilância</small>}
        </td>
        <td>
          <span className="status-pill semantic-pill" data-tone={stateTone(p.state)}>
            {states[p.state] ?? p.state}
          </span>
        </td>
        <td>{pos ? pos.speedKmh + ' km/h' : '—'}</td>
        <td>{!p.live || pos?.ignition == null ? '—' : pos.ignition ? 'Ligada' : 'Desligada'}</td>
        <td>{batteryLabel(pos)}</td>
        <td>{pos?.voltage != null ? pos.voltage + ' V' : '—'}</td>
        <td>
          {fmtTime(pos?.fixTime)}
          {pos?.delayed ? ' · recebido com atraso' : ''}
        </td>
        <td>
          <Place position={pos} place={p.place} street={street} />
        </td>
      </tr>
    );
  },
  // Cada leitura recria os objetos: só redesenha a linha quando algo visível mudou.
  (a, b) =>
    a.street === b.street &&
    a.onSelect === b.onSelect &&
    ['assetId', 'plate', 'state', 'live', 'active', 'guardedAt', 'place'].every((k) => a.payload[k] === b.payload[k]) &&
    a.payload.position?.id === b.payload.position?.id,
);

export function TrackingTable({ rows, filter, streets, onSelect, onPage }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [filter]);
  const paged = useMemo(() => paginateRows(rows, page, PAGE_SIZE), [rows, page]);
  useEffect(() => onPage(paged.rows), [paged, onPage]);
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {[
                'Veículo',
                'Estado',
                'Velocidade',
                'Ignição',
                'Bateria',
                'Alimentação',
                'Último GPS',
                'Localização',
              ].map((label) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paged.rows.map((r) => {
              const pos = r.payload.position;
              const street = pos
                ? (shortAddress(pos.address) ?? streets[spot(pos.latitude, pos.longitude)] ?? null)
                : null;
              return <Row key={r.id} payload={r.payload} street={street} onSelect={onSelect} />;
            })}
          </tbody>
        </table>
        {!rows.length && <p>{filter ? 'Nenhum veículo neste filtro.' : 'Nenhum dispositivo vinculado.'}</p>}
      </div>
      {paged.pages > 1 && (
        <div className="pagination-bar" aria-label="Paginação dos rastreadores">
          <span role="status">
            Página {paged.page} de {paged.pages} · {paged.total} rastreadores
          </span>
          <div className="page-actions">
            <button className="secondary" disabled={paged.page <= 1} onClick={() => setPage(paged.page - 1)}>
              Anterior
            </button>
            <button className="secondary" disabled={paged.page >= paged.pages} onClick={() => setPage(paged.page + 1)}>
              Próxima
            </button>
          </div>
        </div>
      )}
    </>
  );
}
