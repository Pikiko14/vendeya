import JSZip from 'jszip';

/**
 * ExcelJS 4.4 no carga algunos .xlsx con notas de celda (comentarios clásicos o hilos de Excel 365):
 * falla con "Cannot read properties of undefined (reading 'comments')". El importador no usa las
 * notas, así que se quitan del paquete (comentarios, dibujos VML, hilos y personas, con sus
 * relaciones y tipos de contenido) y se vuelve a intentar. Los datos de las celdas no se tocan.
 */
const DROP_PARTS = [/^xl\/comments\d*\.xml$/, /^xl\/drawings\/vmlDrawing\d*\.vml$/, /^xl\/threadedComments\//, /^xl\/persons\//];
const DROP_REL_TYPES = /\/(comments|vmlDrawing|threadedComment|person)"/;

export async function stripXlsxComments(file: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(file);
  const removed: string[] = [];
  for (const name of Object.keys(zip.files)) {
    if (DROP_PARTS.some((re) => re.test(name))) {
      zip.remove(name);
      removed.push(name);
    }
  }
  for (const name of Object.keys(zip.files)) {
    if (/^xl\/worksheets\/_rels\/[^/]+\.rels$/.test(name) || name === 'xl/_rels/workbook.xml.rels') {
      const xml = await zip.file(name)!.async('string');
      zip.file(name, xml.replace(/<Relationship\b[^>]*>/g, (rel) => (DROP_REL_TYPES.test(rel) ? '' : rel)));
    } else if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) {
      const xml = await zip.file(name)!.async('string');
      zip.file(name, xml.replace(/<legacyDrawing\b[^>]*\/>/g, ''));
    }
  }
  const ct = zip.file('[Content_Types].xml');
  if (ct) {
    const xml = await ct.async('string');
    zip.file(
      '[Content_Types].xml',
      xml.replace(/<Override\b[^>]*PartName="\/([^"]+)"[^>]*\/>/g, (o, part: string) => (removed.includes(part) ? '' : o)),
    );
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
