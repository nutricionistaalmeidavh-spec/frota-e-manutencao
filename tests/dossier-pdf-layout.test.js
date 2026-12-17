import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { exportDossier, formatDossierCell } from '../src/dossier-export.js';
test('ano sem separador de milhares, datas locais e valores ausentes explícitos', () => {
  assert.equal(formatDossierCell('year', 2021), '2021');
  assert.equal(formatDossierCell('acquiredOn', '2024-06-01'), '01/06/2024');
  assert.equal(formatDossierCell('lastReadingAt', '2026-12-04T02:30:00Z'), '03/12/2026, 23:30');
  assert.equal(
    formatDossierCell('marginMinor', -59444),
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(-594.44),
  );
  assert.equal(formatDossierCell('costPerKmMinor', null), 'Não informado');
});
test('dossiê executivo tem duas páginas organizadas por veículo e técnico preserva registros longos', async () => {
  const v = {
    vehicle: {
      assetId: 'MUNCK-01',
      plate: 'RTA4C21',
      manufacturer: 'Scania',
      model: 'G Nextgen',
      year: 2021,
      odometer: 86420,
    },
    category: 'Munck',
    unit: 'Ribeirão Preto',
    metrics: { revenueMinor: 296000, expenseMinor: 355444, marginMinor: -59444 },
    profile: { patrimony: { acquiredOn: '2024-06-01' }, photos: [] },
    benchmark: { sample: 2 },
    completeness: 91,
    gaps: ['Data da última leitura'],
    alerts: [],
    sections: {
      maintenance: Array.from({ length: 12 }, (_, i) => ({ id: 'OS-' + i, title: 'Descrição extensa '.repeat(18) })),
    },
  };
  const data = { from: '2026-12-01', to: '2026-12-04', vehicles: [v] };
  const executive = await PDFDocument.load(
    await exportDossier(data, { name: 'Horizonte Içamentos e Transportes' }, 'pdf', 'executive'),
  );
  assert.equal(executive.getPageCount(), 2);
  const tech = await PDFDocument.load(await exportDossier(data, { name: 'Horizonte' }, 'pdf', 'technical'));
  assert.ok(tech.getPageCount() > 2);
  const batch = await PDFDocument.load(
    await exportDossier({ ...data, vehicles: [v, { ...v, vehicle: { ...v.vehicle, plate: 'ABC1D23' } }] }, null, 'pdf'),
  );
  assert.equal(batch.getPageCount(), 4);
});
