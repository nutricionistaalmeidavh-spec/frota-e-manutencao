import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { xlsxToCsv } from '../web/spreadsheet-import.mjs';
import { parseFleetCsv } from '../src/fleet-import.js';
test('XLSX converts first worksheet into canonical import rows', async () => {
  const w = new ExcelJS.Workbook(),
    s = w.addWorksheet('Frota');
  s.addRow(['Código', 'Placa', 'KM atual', 'Horímetro']);
  s.addRow(['M-1', 'ABC1D23', 1000, 25]);
  const bytes = await w.xlsx.writeBuffer();
  const csv = await xlsxToCsv(new File([bytes], 'frota.xlsx'));
  const [row] = parseFleetCsv(csv, { codigo: 'Código', km: 'KM atual', horimetro: 'Horímetro' });
  assert.equal(row.assetId, 'M-1');
  assert.equal(row.odometer, 1000);
  assert.equal(row.hourmeter, 25);
});
