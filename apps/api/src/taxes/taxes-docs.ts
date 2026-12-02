import { formatCOP, TAX_DISCLAIMER, type FilledCasilla } from '@vendeya/shared';
import ExcelJS from 'exceljs';
import { safeCell } from '../accounting/accounting.util';
import { env } from '../config/env';
import type { PdfService } from '../orders/pdf.service';

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** PDF 1.4 de texto (Helvetica), varias páginas, sin dependencias (respaldo si Gotenberg no está). */
export function textPdf(lines: string[]): Buffer {
  const ascii = (s: string) => s.replace(/[–—·]/g, '-').replace(/[“”«»]/g, '"').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, (c) => `\\${c}`);
  const wrapped = lines.flatMap((l) => {
    const out: string[] = [];
    let rest = l;
    while (rest.length > 95) {
      const cut = rest.lastIndexOf(' ', 95) > 40 ? rest.lastIndexOf(' ', 95) : 95;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut).trimStart();
    }
    out.push(rest);
    return out;
  });
  const perPage = 54;
  const pages: string[][] = [];
  for (let i = 0; i < wrapped.length; i += perPage) pages.push(wrapped.slice(i, i + perPage));
  if (!pages.length) pages.push(['']);
  const objs: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const kids: number[] = [];
  for (const page of pages) {
    const content = ['BT', '/F1 10 Tf', '40 800 Td', '14 TL', ...page.map((l) => `(${ascii(l)}) '`), 'ET'].join('\n');
    objs.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
    const contentRef = objs.length;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentRef} 0 R >>`);
    kids.push(objs.length);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

/** HTML → PDF con Gotenberg (mismo servicio de los recibos y la factura); respaldo de texto multipágina. */
export async function renderPdf(pdf: PdfService, html: string, lines: string[]): Promise<Buffer> {
  if (env().NODE_ENV !== 'test') {
    const r = await pdf.renderHtml(html, lines);
    if (r.engine === 'gotenberg') return r.pdf;
  }
  return textPdf(lines);
}

const STYLE = `body{font-family:Helvetica,Arial,sans-serif;color:#111;margin:28px;font-size:11px}h1{font-size:17px;margin:0 0 4px}h2{font-size:13px;margin:18px 0 6px}
table{width:100%;border-collapse:collapse;margin-top:6px}td,th{padding:4px 6px;border-bottom:1px solid #e5e7eb;text-align:left}.r{text-align:right}.n{width:48px;color:#555}
.muted{color:#666}.warn{background:#fff7ed;border:1px solid #fdba74;padding:8px;border-radius:6px;margin:10px 0}.tot td{font-weight:bold}`;

export type FormHeader = { title: string; subtitle: string; rows: Array<[string, string]> };

export function formHtml(h: FormHeader, casillas: FilledCasilla[], extraNotes: string[] = []) {
  const bySection = new Map<string, FilledCasilla[]>();
  for (const c of casillas) bySection.set(c.section, [...(bySection.get(c.section) ?? []), c]);
  const sections = [...bySection.entries()]
    .map(([s, list]) => `<h2>${esc(s)}</h2><table>${list.map((c) => `<tr><td class="n">${c.number}</td><td>${esc(c.label)}${c.note ? `<br><small class="muted">${esc(c.note)}</small>` : ''}</td><td class="r">${formatCOP(c.value)}</td></tr>`).join('')}</table>`)
    .join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(h.title)}</title><style>${STYLE}</style></head><body>
<h1>${esc(h.title)}</h1><div class="muted">${esc(h.subtitle)}</div>
<div class="warn"><b>Borrador.</b> ${esc(TAX_DISCLAIMER)}</div>
<table>${h.rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
${sections}
${extraNotes.length ? `<h2>Notas para tu contador</h2><ul>${extraNotes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
</body></html>`;
}

export function formLines(h: FormHeader, casillas: FilledCasilla[], extraNotes: string[] = []) {
  return [
    h.title,
    h.subtitle,
    `BORRADOR. ${TAX_DISCLAIMER}`,
    '',
    ...h.rows.map(([k, v]) => `${k}: ${v}`),
    '',
    ...casillas.map((c) => `Casilla ${c.number}. ${c.label}: ${formatCOP(c.value)}`),
    ...(extraNotes.length ? ['', 'Notas para tu contador:', ...extraNotes.map((n) => `- ${n}`)] : []),
  ];
}

export function simpleHtml(title: string, subtitle: string, blocks: Array<{ heading?: string; rows?: Array<[string, string]>; table?: { header: string[]; rows: string[][] }; text?: string }>, footer?: string) {
  const body = blocks
    .map((b) => {
      let s = b.heading ? `<h2>${esc(b.heading)}</h2>` : '';
      if (b.rows) s += `<table>${b.rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`;
      if (b.table) s += `<table><thead><tr>${b.table.header.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${b.table.rows.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      if (b.text) s += `<p>${esc(b.text)}</p>`;
      return s;
    })
    .join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${STYLE}</style></head><body><h1>${esc(title)}</h1><div class="muted">${esc(subtitle)}</div>${body}${footer ? `<p class="muted">${esc(footer)}</p>` : ''}</body></html>`;
}

/** Libro de Excel con celdas sanitizadas contra fórmulas (igual que los informes contables). */
export async function workbook(sheets: Array<{ name: string; title?: string; header: string[]; rows: unknown[][]; widths?: number[] }>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VendeYa';
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31));
    if (s.title) {
      ws.addRow([safeCell(s.title)]).font = { bold: true, size: 13 };
      ws.addRow([safeCell(TAX_DISCLAIMER)]).font = { italic: true, color: { argb: 'FF92400E' } };
      ws.addRow([]);
    }
    ws.addRow(s.header.map((h) => safeCell(h))).font = { bold: true };
    for (const r of s.rows) ws.addRow(r.map((v) => safeCell(v)));
    s.header.forEach((_, i) => (ws.getColumn(i + 1).width = s.widths?.[i] ?? (i === 0 ? 12 : 22)));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
