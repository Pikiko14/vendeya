import ExcelJS from 'exceljs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripXlsxComments } from './xlsx-sanitize';

// Archivo generado con openpyxl con notas en B1 y H2 (caso real de usuarios con plantillas comentadas).
const fixture = readFileSync(join(__dirname, '..', '..', 'test', 'fixtures', 'productos-con-notas.xlsx'));

describe('stripXlsxComments', () => {
  it('ExcelJS no puede leer el archivo con notas tal cual', async () => {
    await expect(new ExcelJS.Workbook().xlsx.load(fixture as unknown as ArrayBuffer)).rejects.toThrow();
  });

  it('sin las notas, ExcelJS lo lee y conserva los datos de las celdas', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await stripXlsxComments(fixture)) as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    expect(ws.name).toBe('Productos');
    expect(ws.getRow(1).getCell(1).value).toBe('Nombre');
    expect(ws.getRow(2).getCell(1).value).toBe('Cable USB-C 1 m');
    expect(ws.getRow(2).getCell(8).value).toBe(19900);
    expect(ws.getRow(2).getCell(5).value).toBe('CBL-0001');
  });
});
