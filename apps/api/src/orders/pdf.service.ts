import { Injectable, Logger } from '@nestjs/common';
import { formatCOP, formatDateTime, ORDER_STATUS_LABELS, type OrderStatus } from '@vendeya/shared';
import { safeFetch } from '../common/http';
import { env } from '../config/env';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type ReceiptOrder = {
  number: number;
  status: string;
  createdAt: Date;
  deliveryType: string;
  address: string | null;
  subtotal: number;
  taxTotal: number;
  deliveryCost: number;
  total: number;
  paidTotal: number;
  paymentMethod: string | null;
  customer: { name: string } | null;
  items: Array<{ productName: string; variantTitle: string; saleUnitName: string; quantity: number; unitPrice: number; total: number }>;
};

/** Recibos PDF con Gotenberg (sin JavaScript, sin recursos remotos); respaldo PDF nativo mínimo. */
@Injectable()
export class PdfService {
  private readonly logger = new Logger(PdfService.name);

  html(merchant: { name: string; legalId: string | null }, o: ReceiptOrder) {
    const rows = o.items
      .map((i) => `<tr><td>${esc(i.productName)}${i.variantTitle !== 'Única' ? ` · ${esc(i.variantTitle)}` : ''}<br><small>${esc(i.quantity)} × ${esc(i.saleUnitName)}</small></td><td class="r">${formatCOP(i.unitPrice)}</td><td class="r">${formatCOP(i.total)}</td></tr>`)
      .join('');
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Pedido ${o.number}</title>
<style>body{font-family:Helvetica,Arial,sans-serif;color:#111;margin:32px;font-size:12px}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{padding:6px;border-bottom:1px solid #eee;text-align:left}.r{text-align:right}.tot td{font-weight:bold;border:0}.muted{color:#666}</style></head>
<body><h1>${esc(merchant.name)}</h1><div class="muted">${merchant.legalId ? `NIT ${esc(merchant.legalId)} · ` : ''}Pedido #${o.number} · ${esc(formatDateTime(o.createdAt))}</div>
<p><b>Cliente:</b> ${esc(o.customer?.name ?? 'Mostrador')}<br><b>Entrega:</b> ${o.deliveryType === 'DELIVERY' ? `Domicilio ${esc(o.address ?? '')}` : 'Recoge en tienda'}<br><b>Estado:</b> ${esc(ORDER_STATUS_LABELS[o.status as OrderStatus] ?? o.status)}</p>
<table><thead><tr><th>Producto</th><th class="r">Precio</th><th class="r">Total</th></tr></thead><tbody>${rows}</tbody>
<tfoot><tr><td></td><td class="r">Subtotal</td><td class="r">${formatCOP(o.subtotal)}</td></tr><tr><td></td><td class="r">Envío</td><td class="r">${formatCOP(o.deliveryCost)}</td></tr>
<tr class="tot"><td></td><td class="r">Total</td><td class="r">${formatCOP(o.total)}</td></tr><tr><td></td><td class="r muted">IVA incluido</td><td class="r muted">${formatCOP(o.taxTotal)}</td></tr>
<tr><td></td><td class="r">Pagado</td><td class="r">${formatCOP(o.paidTotal)}</td></tr></tfoot></table>
<p class="muted">Documento informativo, no es factura electrónica. Generado por VendeYa.</p></body></html>`;
  }

  async render(merchant: { name: string; legalId: string | null }, o: ReceiptOrder): Promise<Buffer> {
    const html = this.html(merchant, o);
    if (env().NODE_ENV !== 'test') {
      try {
        const form = new FormData();
        form.append('files', new Blob([html], { type: 'text/html' }), 'index.html');
        const res = await safeFetch(`${env().GOTENBERG_URL}/forms/chromium/convert/html`, { method: 'POST', body: form, timeoutMs: 15_000 });
        if (res.ok) return Buffer.from(await res.arrayBuffer());
        this.logger.warn(`Gotenberg respondió ${res.status}; se usa PDF de respaldo`);
      } catch (e) {
        this.logger.warn(`Gotenberg no disponible (${(e as Error).message}); se usa PDF de respaldo`);
      }
    }
    return this.fallbackPdf([
      merchant.name,
      `Pedido #${o.number} - ${formatDateTime(o.createdAt)}`,
      `Cliente: ${o.customer?.name ?? 'Mostrador'}`,
      '',
      ...o.items.map((i) => `${i.quantity} x ${i.productName} ${i.variantTitle !== 'Única' ? `(${i.variantTitle})` : ''} ${formatCOP(i.total)}`),
      '',
      `Envio: ${formatCOP(o.deliveryCost)}`,
      `TOTAL: ${formatCOP(o.total)}`,
      `Pagado: ${formatCOP(o.paidTotal)}`,
    ]);
  }

  /**
   * HTML → PDF con Gotenberg (recursos adjuntos como archivos del mismo formulario: el contenedor
   * solo permite file:///tmp) y respaldo PDF nativo de texto si Gotenberg no está disponible.
   */
  async renderHtml(html: string, fallbackLines: string[], assets: Array<{ name: string; data: Buffer; type: string }> = []): Promise<{ pdf: Buffer; engine: 'gotenberg' | 'native' }> {
    if (env().NODE_ENV !== 'test') {
      try {
        const form = new FormData();
        form.append('files', new Blob([html], { type: 'text/html' }), 'index.html');
        for (const a of assets) form.append('files', new Blob([new Uint8Array(a.data)], { type: a.type }), a.name);
        form.append('preferCssPageSize', 'false');
        const res = await safeFetch(`${env().GOTENBERG_URL}/forms/chromium/convert/html`, { method: 'POST', body: form, timeoutMs: 20_000 });
        if (res.ok) return { pdf: Buffer.from(await res.arrayBuffer()), engine: 'gotenberg' };
        this.logger.warn(`Gotenberg respondió ${res.status}; se usa PDF de respaldo`);
      } catch (e) {
        this.logger.warn(`Gotenberg no disponible (${(e as Error).message}); se usa PDF de respaldo`);
      }
    }
    return { pdf: this.fallbackPdf(fallbackLines), engine: 'native' };
  }

  /** PDF 1.4 de texto plano (Helvetica) generado sin dependencias. */
  fallbackPdf(lines: string[]): Buffer {
    const ascii = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, (c) => `\\${c}`);
    const content = ['BT', '/F1 11 Tf', '50 800 Td', '14 TL', ...lines.map((l) => `(${ascii(l)}) '`), 'ET'].join('\n');
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
      `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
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
}
