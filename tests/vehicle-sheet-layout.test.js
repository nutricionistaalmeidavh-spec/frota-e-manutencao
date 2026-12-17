import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
test('ficha existente precede o card de gerenciamento e não navega para relatórios', () => {
  const records = source('web/records-screen.jsx');
  assert.match(records, /<VehicleSheet\b[\s\S]*<SelectedRecord\b/);
  assert.doesNotMatch(source('web/main.jsx') + records, /setDossierAssetId|Ver dossiê 360°/);
  const sheet = source('web/vehicle-sheet.jsx');
  for (const name of [
    'Resumo',
    'Revisões',
    'Manutenções',
    'Abastecimentos',
    'Documentos',
    'Equipamentos',
    'Serviços',
    'Financeiro',
    'Rastreamento',
    'Patrimônio',
    'Comparativos',
    'Exportações',
    'Pneus',
    'Checklists',
    'Fretes',
  ])
    assert.ok(sheet.includes(name), name);
  assert.match(sheet, /useVehicleDossier/);
});
test('central de relatórios mantém emissão complementar sem duplicar ficha', () => {
  const reports = source('web/reports-workspace.jsx');
  assert.match(reports, /Emissão de fichas/);
  assert.match(reports, /DossierWorkspace/);
  const dossier = source('web/dossier-workspace.jsx');
  assert.match(dossier, /export function useVehicleDossier/);
  assert.match(dossier, /export function DossierAssetPart/);
  assert.doesNotMatch(dossier, /data\.vehicles\.map\(d=><AssetCard/);
});
