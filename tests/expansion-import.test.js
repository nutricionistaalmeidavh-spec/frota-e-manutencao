import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFleetCsv, previewFleetCsv } from '../src/fleet-import.js';
test('P0 CSV valida linhas e não sobrescreve registros', async () => {
  const csv = 'codigo;placa;km;horimetro\nCAM-1;ABC1D23;1500;12\nCAM-2;DEF2G34;2000;20\nCAM-2;DEF2G34;2000;20';
  assert.equal(parseFleetCsv(csv).length, 3);
  const result = await previewFleetCsv(csv, [{ assetId: 'CAM-1', plate: 'ABC1D23' }]);
  assert.deepEqual(
    result.map((x) => x.status),
    ['duplicate', 'ready', 'duplicate'],
  );
});
test('P0 CSV aceita campo entre aspas e rejeita cabeçalho ausente', () => {
  assert.equal(parseFleetCsv('codigo,placa,km,horimetro\n"CAM,1",ABC1D23,100,0')[0].assetId, 'CAM,1');
  assert.throws(() => parseFleetCsv('foo,bar\n1,2'), /cabeçalho/i);
});
