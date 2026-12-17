import ExcelJS from 'exceljs/dist/exceljs.min.js';
const escapeCell = (v) => '"' + String(v ?? '').replaceAll('"', '""') + '"';
const norm = (x) =>
  String(x ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
const MAX_ROWS = 1000,
  MAX_COLS = 50,
  HEADER_SCAN = 15;
const value = (cell) => {
  const v = cell.value;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (v && typeof v === 'object' && 'formula' in v) {
    if (v.result === undefined) throw Error('Fórmula sem resultado salvo. Abra e salve a planilha antes de importar.');
    return v.result instanceof Date ? v.result.toISOString().slice(0, 10) : v.result;
  }
  if (v && typeof v === 'object') return cell.text;
  return v ?? '';
};
// Header = first row (within the top rows) with at least 3 filled cells. Rows above it
// (logo, company name, "CONTROLE DE COMBUSTÍVEL") are treated as decoration.
function sheetTable(sheet) {
  const cols = Math.min(sheet.columnCount, MAX_COLS + 1);
  if (sheet.columnCount > MAX_COLS) throw Error(`Aba "${sheet.name}": limite de ${MAX_COLS} colunas.`);
  const read = (i) => Array.from({ length: cols }, (_, j) => value(sheet.getRow(i).getCell(j + 1)));
  let headerAt = 0;
  for (let i = 1; i <= Math.min(sheet.rowCount, HEADER_SCAN); i++) {
    if (read(i).filter((c) => String(c).trim()).length >= 3) {
      headerAt = i;
      break;
    }
  }
  if (!headerAt) return null;
  const raw = read(headerAt),
    used = raw.map((h, j) => (String(h).trim() ? j : -1)).filter((j) => j >= 0);
  const header = used.map((j) => String(raw[j]).trim()),
    rows = [];
  for (let i = headerAt + 1; i <= sheet.rowCount; i++) {
    const r = read(i),
      cells = used.map((j) => r[j]);
    if (cells.some((c) => String(c).trim())) rows.push(cells);
  }
  return { header, rows };
}
// Converts every worksheet (e.g. one tab per month) into one CSV with an extra "aba" column.
// All filled worksheets must share the same columns; empty tabs are skipped.
export async function xlsxToCsv(file, { allSheets = true } = {}) {
  if (file.size > 5 * 1024 * 1024) throw Error('Planilha acima de 5 MB.');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheets = allSheets ? workbook.worksheets : workbook.worksheets.slice(0, 1);
  if (!sheets.length) throw Error('Planilha sem abas.');
  let header = null;
  const out = [];
  for (const sheet of sheets) {
    const t = sheetTable(sheet);
    if (!t || !t.rows.length) continue;
    if (!header) header = t.header;
    else if (t.header.map(norm).join('|') !== header.map(norm).join('|'))
      throw Error(`Aba "${sheet.name}" tem colunas diferentes das outras abas (${t.header.join(', ')}).`);
    for (const r of t.rows) out.push([...r, sheet.name]);
    if (out.length > MAX_ROWS) throw Error(`Limite de ${MAX_ROWS} linhas por lote somando todas as abas.`);
  }
  if (!header) throw Error('Nenhuma aba com dados encontrada.');
  return [[...header, 'aba'], ...out].map((r) => r.map(escapeCell).join(';')).join('\n');
}
