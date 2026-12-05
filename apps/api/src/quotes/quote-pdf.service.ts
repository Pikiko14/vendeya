import { Injectable, Logger } from '@nestjs/common';
import { formatCOP, formatDate } from '@vendeya/shared';
import { FiscalProfileService, type FiscalBusiness } from '../fiscal/fiscal-profile.service';
import { brandColor, type EmailBrand } from '../mail/email-template';
import { MerchantBrandService } from '../mail/merchant-brand.service';
import { PdfService } from '../orders/pdf.service';
import { PrismaService } from '../prisma/prisma.service';
import { QUOTE_STATUS_LABELS, quoteFilename, type QuoteStatus } from './quote-rules';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Texto multilínea escapado (notas y condiciones). */
const multiline = (s: string | null | undefined) => esc(s ?? '').replace(/\r?\n/g, '<br>');

export type QuoteForPdf = {
  number: number;
  status: string;
  createdAt: Date;
  validUntil: Date;
  deliveryType: string;
  address: string | null;
  neighborhood: string | null;
  subtotal: number;
  taxTotal: number;
  deliveryCost: number;
  total: number;
  notes: string | null;
  terms: string | null;
  customer: { name: string; phone: string; email: string | null } | null;
  items: Array<{ productName: string; variantTitle: string; saleUnitName: string; quantity: number; unitPrice: number; taxRate: number; total: number }>;
};

export type SellerInfo = { name: string; lines: string[]; color: string; logo?: Buffer };

const REGIME: Record<FiscalBusiness['einvoicingRegime'], string> = {
  RESPONSABLE_IVA: 'Responsable de IVA',
  NO_RESPONSABLE_IVA: 'No responsable de IVA',
  SIMPLE: 'Régimen Simple de Tributación',
};

/**
 * PDF de la cotización con la marca del comercio (logo, color de su tienda) y sus datos fiscales leídos de
 * `src/fiscal` (razón social, NIT con DV, régimen, dirección). Usa el mismo motor que facturas y recibos
 * (Gotenberg sin JavaScript ni recursos remotos; el logo va como archivo del formulario) con respaldo nativo.
 */
@Injectable()
export class QuotePdfService {
  private readonly logger = new Logger(QuotePdfService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pdf: PdfService,
    private readonly fiscal: FiscalProfileService,
    private readonly brand: MerchantBrandService,
  ) {}

  /** Marca + datos fiscales del comercio (una sola fuente: Configuración → Datos del negocio). */
  async seller(): Promise<{ info: SellerInfo; brand: EmailBrand | undefined }> {
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { name: true, legalIdType: true, legalId: true, city: true, phone: true, whatsappPhone: true, email: true } });
    const b = await this.fiscal.business().catch((e: Error) => {
      this.logger.warn(`Datos fiscales no disponibles para la cotización: ${e.message}`);
      return null;
    });
    const nit = b?.nit ? `${b.idType ?? 'NIT'} ${b.nit}${b.dv !== null && b.dv !== undefined && (b.idType ?? 'NIT') === 'NIT' ? `-${b.dv}` : ''}` : m.legalId ? `${m.legalIdType} ${m.legalId}` : null;
    const name = b?.tradeName || m.name;
    const brand = await this.brand.current({ name, legalId: nit });
    const lines = [
      b?.legalName && b.legalName !== name ? b.legalName : null,
      nit,
      b ? REGIME[b.einvoicingRegime] : null,
      [b?.address, b?.cityName ?? m.city].filter(Boolean).join(', ') || null,
      (b?.phone ?? m.whatsappPhone ?? m.phone) ? `Tel. ${b?.phone ?? m.whatsappPhone ?? m.phone}` : null,
      b?.billingEmail ?? m.email ?? null,
    ].filter((x): x is string => !!x);
    return { info: { name, lines, color: brandColor(brand?.color), logo: brand?.logo }, brand };
  }

  html(seller: SellerInfo, q: QuoteForPdf, hasLogo: boolean): string {
    const rows = q.items
      .map(
        (i) =>
          `<tr><td>${esc(i.productName)}${i.variantTitle !== 'Única' ? ` · ${esc(i.variantTitle)}` : ''}</td><td class="r">${esc(i.quantity)}</td><td>${esc(i.saleUnitName)}</td><td class="r">${formatCOP(i.unitPrice)}</td><td class="r">${i.taxRate ? `${esc(i.taxRate)}%` : '—'}</td><td class="r">${formatCOP(i.total)}</td></tr>`,
      )
      .join('');
    const c = seller.color;
    const status = QUOTE_STATUS_LABELS[q.status as QuoteStatus] ?? q.status;
    const watermark = ['VOIDED', 'EXPIRED'].includes(q.status) ? `<div class="banner">Cotización ${esc(status.toLowerCase())}: sin validez</div>` : '';
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Cotización ${q.number}</title>
<style>@page{size:letter;margin:14mm}body{font-family:Helvetica,Arial,sans-serif;color:#111;font-size:11px;margin:0}
.bar{height:6px;background:${c};border-radius:3px;margin-bottom:14px}.head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.logo{max-height:60px;max-width:200px;display:block;margin-bottom:6px}h1{font-size:18px;margin:0;color:${c}}.muted{color:#555}.doc{text-align:right}.doc h2{font-size:20px;margin:0;color:${c}}
.grid{display:flex;gap:14px;margin:14px 0}.box{flex:1;border:1px solid #e5e7eb;border-radius:6px;padding:8px}.box b{display:block;font-size:9px;text-transform:uppercase;color:#555;margin-bottom:3px}
table{width:100%;border-collapse:collapse;margin-top:6px}th{background:${c};color:#fff;font-size:9px;text-transform:uppercase;text-align:left;padding:6px}td{padding:6px;border-bottom:1px solid #eee;vertical-align:top}.r{text-align:right}
.tot{margin-left:auto;width:45%;margin-top:8px}.tot td{border:0;padding:3px 6px}.tot .big td{font-size:14px;font-weight:bold;border-top:2px solid ${c}}
.banner{background:#fee2e2;border:1px solid #ef4444;padding:4px 8px;margin-bottom:8px;font-weight:bold;text-align:center}.foot{margin-top:18px;font-size:9px;color:#555}.sec{margin-top:12px}.sec b{display:block;margin-bottom:2px}</style></head><body>
<div class="bar"></div>${watermark}
<div class="head"><div>${hasLogo ? '<img class="logo" src="logo.png" alt="">' : ''}<h1>${esc(seller.name)}</h1><div class="muted">${seller.lines.map(esc).join('<br>')}</div></div>
<div class="doc"><h2>Cotización</h2><div><b>No. ${q.number}</b></div><div class="muted">Fecha: ${esc(formatDate(q.createdAt))}</div><div><b>Válida hasta: ${esc(formatDate(q.validUntil))}</b></div></div></div>
<div class="grid"><div class="box"><b>Cliente</b>${esc(q.customer?.name ?? '')}<br><span class="muted">${esc(q.customer?.phone ?? '')}${q.customer?.email ? ` · ${esc(q.customer.email)}` : ''}</span></div>
<div class="box"><b>Entrega</b>${q.deliveryType === 'DELIVERY' ? `Domicilio: ${esc(q.address ?? '')}${q.neighborhood ? `, ${esc(q.neighborhood)}` : ''}` : 'Recoge en tienda'}</div></div>
<table><thead><tr><th>Producto</th><th class="r">Cant.</th><th>Unidad</th><th class="r">Precio</th><th class="r">IVA</th><th class="r">Total</th></tr></thead><tbody>${rows}</tbody></table>
<table class="tot"><tr><td>Subtotal</td><td class="r">${formatCOP(q.subtotal)}</td></tr>${q.deliveryCost ? `<tr><td>Domicilio</td><td class="r">${formatCOP(q.deliveryCost)}</td></tr>` : ''}
<tr class="big"><td>Total</td><td class="r">${formatCOP(q.total)}</td></tr><tr><td class="muted">IVA incluido</td><td class="r muted">${formatCOP(q.taxTotal)}</td></tr></table>
${q.notes ? `<div class="sec"><b>Notas</b>${multiline(q.notes)}</div>` : ''}${q.terms ? `<div class="sec"><b>Condiciones</b>${multiline(q.terms)}</div>` : ''}
<div class="foot">Precios en pesos colombianos (COP) con IVA incluido. Esta cotización no es una factura y está sujeta a disponibilidad de inventario. Generada con VendeYa.</div>
</body></html>`;
  }

  async render(q: QuoteForPdf, seller?: SellerInfo): Promise<{ pdf: Buffer; filename: string }> {
    const s = seller ?? (await this.seller()).info;
    const assets = s.logo ? [{ name: 'logo.png', data: s.logo, type: 'image/png' }] : [];
    const fallback = [
      s.name,
      ...s.lines.slice(0, 3),
      '',
      `COTIZACION No. ${q.number} - ${formatDate(q.createdAt)}`,
      `Valida hasta: ${formatDate(q.validUntil)}`,
      `Cliente: ${q.customer?.name ?? ''} ${q.customer?.phone ?? ''}`,
      '',
      ...q.items.slice(0, 35).map((i) => `${i.quantity} ${i.saleUnitName} x ${i.productName}${i.variantTitle !== 'Única' ? ` (${i.variantTitle})` : ''}  ${formatCOP(i.unitPrice)}  = ${formatCOP(i.total)}`),
      '',
      `Subtotal: ${formatCOP(q.subtotal)}`,
      ...(q.deliveryCost ? [`Domicilio: ${formatCOP(q.deliveryCost)}`] : []),
      `TOTAL: ${formatCOP(q.total)} (IVA incluido ${formatCOP(q.taxTotal)})`,
      ...(q.terms ? ['', `Condiciones: ${q.terms.replace(/\s+/g, ' ').slice(0, 90)}`] : []),
    ];
    const { pdf } = await this.pdf.renderHtml(this.html(s, q, assets.length > 0), fallback, assets);
    return { pdf, filename: quoteFilename(q.number) };
  }
}
