import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { xlsxToCsv } from '../web/spreadsheet-import.mjs';
import { createFleetImport } from '../src/fleet-import.js';
// Mirrors the customer layout: logo/title rows, header on row 5, one tab per month.
async function monthlyWorkbook() {
  const w = new ExcelJS.Workbook();
  for (const [name, rows] of [
    ['FEVEREIRO', []],
    [
      'OUTUBRO',
      [
        ['POSTO PRIME 11', new Date('2026-10-02'), 80, 563.2, ''],
        ['POSTO DA CIDADE', new Date('2026-10-03'), 17.68, 150, ''],
      ],
    ],
    ['NOVEMBRO', [['POSTO PRIME 11', new Date('2026-11-05'), 63.8, 465.13, '']]],
  ]) {
    const s = w.addWorksheet(name);
    s.addRow(['LOCA MUNCK']);
    s.addRow([]);
    s.addRow(['', 'CONTROLE DE COMBUSTÍVEL']);
    s.addRow([]);
    s.addRow(['DESPESA', 'DATA', 'LITROS', 'VALOR', 'OBSERVAÇÕES']);
    rows.forEach((r) => s.addRow(r));
  }
  return new File([await w.xlsx.writeBuffer()], 'combustivel.xlsx');
}
const repo = (list = []) => ({
  list: async () => list.map((p) => ({ id: p.id, payload: p })),
  save: async (p) => {
    list.push(p);
    return p;
  },
});
test('XLSX junta todas as abas mensais e ignora título acima do cabeçalho', async () => {
  const csv = await xlsxToCsv(await monthlyWorkbook());
  const lines = csv.split('\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0], /"DESPESA";"DATA";"LITROS";"VALOR";"OBSERVAÇÕES";"aba"/);
  assert.match(lines[3], /NOVEMBRO/);
});
test('Abastecimentos importam com veículo escolhido, valor total e reimportação duplicada', async () => {
  const csv = await xlsxToCsv(await monthlyWorkbook()),
    fuelings = [];
  const imp = createFleetImport({
    fleet: { vehicles: repo([{ id: 'M02', assetId: 'M02', plate: 'ABC1D23' }]), fuelings: repo(fuelings) },
    saveVehicle: async () => {},
    orders: repo(),
  });
  const p = await imp.actions.preview({ csv, kind: 'fuelings', defaultAssetId: 'M02' });
  assert.deepEqual(
    p.rows.map((r) => r.status),
    ['ready', 'ready', 'ready'],
  );
  assert.equal(p.rows[0].sheet, 'OUTUBRO');
  assert.equal(p.rows[0].payload.totalMinor, 56320);
  assert.equal(p.rows[0].payload.receiptRef, 'POSTO PRIME 11');
  assert.equal((await imp.actions.apply({ csv, kind: 'fuelings', defaultAssetId: 'M02' })).imported, 3);
  assert.deepEqual(
    (await imp.actions.preview({ csv, kind: 'fuelings', defaultAssetId: 'M02' })).rows.map((r) => r.status),
    ['duplicate', 'duplicate', 'duplicate'],
  );
  assert.match((await imp.actions.preview({ csv, kind: 'fuelings' })).rows[0].reason, /veículo/i);
});
test('Despesas mensais viram manutenção histórica com vencimento e valor em reais', async () => {
  const csv = 'DESPESA;VENCIMENTO;PAGAMENTO;VALOR;OBSERVAÇÕES;aba\nNETO MOLAS;18/07/2026;PIX;R$ 697,00;;MAIO';
  const imp = createFleetImport({
    fleet: { vehicles: repo([{ id: 'M02', assetId: 'M02', plate: 'ABC1D23' }]), fuelings: repo() },
    saveVehicle: async () => {},
    orders: repo(),
  });
  const [r] = (await imp.actions.preview({ csv, kind: 'maintenance', defaultAssetId: 'M02' })).rows;
  assert.equal(r.status, 'ready');
  assert.equal(r.payload.items[0].unitCostMinor, 69700);
  assert.equal(r.sheet, 'MAIO');
});
test('Abas com colunas diferentes são recusadas com o nome da aba', async () => {
  const w = new ExcelJS.Workbook();
  w.addWorksheet('A').addRow(['DATA', 'LITROS', 'VALOR']);
  w.getWorksheet('A').addRow(['2026-01-01', 1, 2]);
  const b = w.addWorksheet('B');
  b.addRow(['DATA', 'KM', 'VALOR']);
  b.addRow(['2026-01-01', 1, 2]);
  await assert.rejects(xlsxToCsv(new File([await w.xlsx.writeBuffer()], 'x.xlsx')), /Aba "B"/);
});
