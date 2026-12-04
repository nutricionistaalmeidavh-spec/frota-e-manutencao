import ExcelJS from 'exceljs/dist/exceljs.min.js';
const escapeCell=v=>'"'+String(v??'').replaceAll('"','""')+'"';
export async function xlsxToCsv(file){
 if(file.size>5*1024*1024)throw Error('Planilha acima de 5 MB.');
 const workbook=new ExcelJS.Workbook();
 await workbook.xlsx.load(await file.arrayBuffer());
 const sheet=workbook.worksheets[0];
 if(!sheet)throw Error('Planilha sem abas.');
 if(sheet.rowCount>1001||sheet.columnCount>50)throw Error('Limite de 1000 linhas e 50 colunas por lote.');
 const rows=[];
 const value=cell=>{
  const v=cell.value;
  if(v instanceof Date)return v.toISOString().slice(0,10);
  if(v&&typeof v==='object'&&'formula' in v){if(v.result===undefined)throw Error('Fórmula sem resultado salvo. Abra e salve a planilha antes de importar.');return v.result instanceof Date?v.result.toISOString().slice(0,10):v.result}
  if(v&&typeof v==='object')return cell.text;
  return v??'';
 };
 for(let i=1;i<=sheet.rowCount;i++){const row=sheet.getRow(i);rows.push(Array.from({length:sheet.columnCount},(_,j)=>escapeCell(value(row.getCell(j+1)))).join(';'))}
 return rows.join('\n');
}
