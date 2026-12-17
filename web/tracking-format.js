export const shortAddress = (a) =>
  a
    ? String(a)
        .split(',')
        .map((x) => x.trim())
        .filter((x) => x && !/^(BR|Brasil|Brazil)$/i.test(x))
        .slice(0, 3)
        .join(', ')
    : null;
export const fmtTime = (x) => (x ? new Date(x).toLocaleString('pt-BR') : '—');
export const fmtDuration = (ms) => {
  const m = Math.round((ms ?? 0) / 60000);
  return Math.floor(m / 60) + 'h ' + (m % 60) + 'min';
};
export const states = {
  moving: 'Em movimento',
  stopped: 'Estacionado',
  offline: 'Sem sinal recente',
  unavailable: 'Servidor indisponível',
  missing: 'Dispositivo ausente',
  revoked: 'Revogado',
};
export const spot = (lat, lon) =>
  Number.isFinite(lat) && Number.isFinite(lon) ? lat.toFixed(4) + ',' + lon.toFixed(4) : '';
