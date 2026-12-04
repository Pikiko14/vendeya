import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { ElectronicDocument } from '@prisma/client';
import { DOCUMENT_TYPES, FISCAL_RESPONSIBILITIES, formatDate, ID_TYPES, isSupportDocumentType, TAX_CODES, TAX_REGIMES, type EDocumentType, type FiscalResponsibility, type TaxRegime } from '@vendeya/shared';
import QRCode from 'qrcode';
import { AuditService } from '../audit/audit.service';
import { requireMerchantId } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { ChatService } from '../chat/chat.service';
import { env } from '../config/env';
import { MerchantBrandService } from '../mail/merchant-brand.service';
import { MailService } from '../mail/mail.service';
import { PdfService } from '../orders/pdf.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { money, PAYMENT_MEANS, type PartySnapshot, type ResolutionSnapshot } from './ubl';
import type { InvoiceLineResult, TaxSubtotal, WithholdingResult } from '@vendeya/shared';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Centavos → "$1.234.567,89" (formato colombiano). */
export function cop(cents: number | bigint) {
  const v = Number(cents);
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  const pesos = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}$${pesos},${String(abs % 100).padStart(2, '0')}`;
}

const LINK_TTL_MS = 72 * 3600_000;

/**
 * Representación gráfica (PDF), archivos (XML/PDF en almacenamiento privado con retención) y entrega
 * al adquiriente (correo con adjuntos y enlace firmado por WhatsApp/Chat Center).
 */
@Injectable()
export class EInvoicingDeliveryService {
  private readonly logger = new Logger('EInvoicingDelivery');

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly pdf: PdfService,
    private readonly mail: MailService,
    private readonly brand: MerchantBrandService,
    private readonly chat: ChatService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  storeXml(key: string, xml: string) {
    return this.storage.put(key, Buffer.from(xml, 'utf8'), 'application/xml');
  }

  private async find(id: string) {
    const d = await this.prisma.db.electronicDocument.findFirst({ where: { id } });
    if (!d) throw new NotFoundException('Documento no encontrado');
    return d;
  }

  // ───────────── PDF ─────────────

  async html(d: ElectronicDocument, logo: { name: string } | null) {
    const seller = d.seller as unknown as PartySnapshot;
    const customer = d.customer as unknown as PartySnapshot;
    const lines = d.lines as unknown as InvoiceLineResult[];
    const subtotals = d.taxSubtotals as unknown as TaxSubtotal[];
    const withholdings = d.withholdings as unknown as WithholdingResult[];
    const r = d.resolution as unknown as ResolutionSnapshot | null;
    const type = DOCUMENT_TYPES[d.type as EDocumentType]?.label ?? d.type;
    const qr = d.qrData ? await QRCode.toString(d.qrData, { type: 'svg', margin: 0, width: 132, errorCorrectionLevel: 'M' }) : '';
    const related = d.relatedDocumentId ? await this.prisma.db.electronicDocument.findFirst({ where: { id: d.relatedDocumentId }, select: { fullNumber: true, cufe: true, issueDate: true } }) : null;
    const party = (p: PartySnapshot) => {
      const id = `${ID_TYPES[p.idType]?.label ?? p.idType} ${esc(p.idNumber)}${p.idType === 'NIT' && p.dv !== undefined ? `-${p.dv}` : ''}`;
      const resp = (p.responsibilities ?? []).map((x) => `${x} ${FISCAL_RESPONSIBILITIES[x as FiscalResponsibility] ?? ''}`).join(', ');
      return `<b>${esc(p.name)}</b>${p.tradeName && p.tradeName !== p.name ? `<br>${esc(p.tradeName)}` : ''}<br>${id}${p.regime ? `<br>${esc(TAX_REGIMES[p.regime as TaxRegime] ?? p.regime)}` : ''}${resp ? `<br><small>${esc(resp)}</small>` : ''}${p.address ? `<br>${esc(p.address)}` : ''}${p.cityCode ? ` · DANE ${esc(p.cityCode)}` : ''}${p.email ? `<br>${esc(p.email)}` : ''}${p.phone ? ` · ${esc(p.phone)}` : ''}`;
    };
    const rows = lines
      .map((l) => `<tr><td>${l.lineNumber}</td><td>${esc(l.description)}${l.sku ? `<br><small>${esc(l.sku)}</small>` : ''}</td><td class="r">${l.quantity}</td><td class="r">${cop(l.unitPriceGross)}</td><td class="r">${l.discountGross ? cop(l.discountGross) : ''}</td><td class="r">${cop(l.base)}</td><td>${esc(TAX_CODES[l.taxCode]?.label ?? l.taxCode)}</td><td class="r">${cop(l.tax)}</td><td class="r">${cop(l.gross)}</td></tr>`)
      .join('');
    const taxRows = subtotals.map((t) => `<tr><td>${t.scheme} ${t.rate} %</td><td class="r">${cop(t.base)}</td><td class="r">${cop(t.tax)}</td></tr>`).join('');
    const whRows = withholdings.map((w) => `<tr><td>${w.scheme} ${esc(w.rateLabel)}</td><td class="r">${cop(w.base)}</td><td class="r">${cop(w.amount)}</td></tr>`).join('');
    const pm = PAYMENT_MEANS[d.paymentMeans];
    const support = isSupportDocumentType(d.type);
    const resText =
      r && !r.internal
        ? `Autorización de numeración de ${support ? 'documento soporte' : 'facturación'} DIAN No. ${esc(r.resolutionNumber)} del ${esc(r.validFrom)}, rango ${r.prefix ? `${esc(r.prefix)}` : ''}${r.rangeFrom} al ${r.prefix ? `${esc(r.prefix)}` : ''}${r.rangeTo}${r.prefix ? `, prefijo ${esc(r.prefix)}` : ''}, vigente hasta ${esc(r.validTo)}.`
        : support
          ? 'Consecutivo de notas de ajuste del adquiriente.'
          : 'Consecutivo de notas del emisor.';
    const statusBanner =
      (d.environment !== 'PRODUCCION' ? '<div class="banner">Documento de HABILITACIÓN (pruebas): sin validez fiscal</div>' : '') +
      (d.contingency ? '<div class="banner">Emitido en contingencia: venta registrada sin conexión y transmitida posteriormente</div>' : '');
    const keyName = support ? 'CUDS' : d.type === 'INVOICE' ? 'CUFE' : 'CUDE';
    // Documento soporte: lo genera el comercio (adquiriente) y el vendedor es el no obligado a facturar.
    const headParty = support ? customer : seller;
    const otherBox = support ? `<b>Vendedor (no obligado a facturar)</b><br>${party(seller)}` : `<b>Adquiriente</b><br>${party(customer)}`;
    const refLabel = support ? 'Documento soporte referenciado' : 'Factura referenciada';
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(type)} ${esc(d.fullNumber)}</title>
<style>@page{size:letter;margin:14mm}body{font-family:Helvetica,Arial,sans-serif;color:#111;font-size:10px}h1{font-size:15px;margin:0}table{width:100%;border-collapse:collapse}td,th{padding:4px;border-bottom:1px solid #e5e7eb;text-align:left;vertical-align:top}th{background:#f3f4f6;font-size:9px;text-transform:uppercase}.r{text-align:right}.grid{display:flex;gap:16px;margin:10px 0}.box{flex:1;border:1px solid #e5e7eb;border-radius:6px;padding:8px}.muted{color:#555}.banner{background:#fef3c7;border:1px solid #f59e0b;padding:4px 8px;margin-bottom:8px;font-weight:bold;text-align:center}.head{display:flex;justify-content:space-between;align-items:flex-start}.logo{max-height:56px;max-width:180px}.tot td{font-weight:bold;font-size:12px}.key{word-break:break-all;font-family:monospace;font-size:8px}.foot{display:flex;gap:16px;align-items:flex-start;margin-top:12px}small{color:#555}</style></head><body>
${statusBanner}
<div class="head"><div>${logo ? `<img class="logo" src="${logo.name}" alt=""><br>` : ''}<div class="muted">${party(headParty)}</div></div>
<div style="text-align:right"><h1>${esc(type)}</h1><div style="font-size:14px;font-weight:bold">No. ${esc(d.fullNumber)}</div><div>Fecha de emisión: ${d.issueDate ? esc(formatDate(d.issueDate)) : ''} ${d.issueDate ? new Date(d.issueDate.getTime() - 5 * 3600_000).toISOString().slice(11, 19) : ''}</div>${d.dueDate ? `<div>Vence: ${esc(formatDate(d.dueDate))}</div>` : ''}<div>Forma de pago: ${pm?.form === '2' ? 'Crédito' : 'Contado'} · Medio: ${esc(pm?.label ?? d.paymentMeans)}</div></div></div>
<div class="grid"><div class="box">${otherBox}</div>${related ? `<div class="box"><b>${refLabel}</b><br>No. ${esc(related.fullNumber)}<br>Concepto ${esc(d.reasonCode)}: ${esc(d.reasonDescription)}<br><span class="key">${support ? 'CUDS' : 'CUFE'} ${esc(related.cufe)}</span></div>` : ''}</div>
<table><thead><tr><th>#</th><th>Descripción</th><th class="r">Cant.</th><th class="r">Precio unit. (imp. incl.)</th><th class="r">Desc.</th><th class="r">Base</th><th>Impuesto</th><th class="r">Valor imp.</th><th class="r">Total</th></tr></thead><tbody>${rows}</tbody></table>
<div class="grid"><div class="box"><b>Impuestos</b><table><thead><tr><th>Tributo</th><th class="r">Base</th><th class="r">Valor</th></tr></thead><tbody>${taxRows || '<tr><td colspan="3">Sin impuestos (excluido)</td></tr>'}</tbody></table>
${whRows ? `<b>Retenciones (informativas, las practica el comprador)</b><table><tbody>${whRows}</tbody></table>` : ''}</div>
<div class="box"><table><tbody><tr><td>Subtotal (base)</td><td class="r">${cop(d.lineExtension)}</td></tr><tr><td>IVA</td><td class="r">${cop(d.ivaTotal)}</td></tr><tr><td>Impuesto al consumo (INC)</td><td class="r">${cop(d.incTotal)}</td></tr><tr class="tot"><td>Total a pagar</td><td class="r">${cop(d.payable)}</td></tr>${Number(d.withholdingTotal) ? `<tr><td class="muted">Retenciones informativas</td><td class="r muted">${cop(d.withholdingTotal)}</td></tr><tr><td class="muted">Neto tras retenciones</td><td class="r muted">${cop(Number(d.payable) - Number(d.withholdingTotal))}</td></tr>` : ''}</tbody></table></div></div>
${d.notes ? `<p><b>Observaciones:</b> ${esc(d.notes)}</p>` : ''}
<div class="foot"><div>${qr}</div><div style="flex:1"><b>${keyName}:</b><div class="key">${esc(d.cufe ?? 'pendiente')}</div><p class="muted">${resText}</p><p class="muted">Representación gráfica de ${esc(type.toLowerCase())}. Proveedor tecnológico: ${esc(d.providerName ?? '')}. Software: VendeYa. Valores en pesos colombianos (COP).</p></div></div>
</body></html>`;
  }

  /** Genera y guarda el PDF si aún no existe (requiere CUFE/QR del proveedor). */
  async ensurePdf(id: string): Promise<string> {
    const d = await this.find(id);
    if (d.pdfKey) return d.pdfKey;
    if (!d.cufe) throw new ConflictException({ message: 'El documento aún no tiene CUFE: espera a que el proveedor lo procese', code: 'DOCUMENT_NOT_SENT' });
    const merchant = await this.prisma.db.merchant.findFirstOrThrow({ select: { logoKey: true } });
    const assets: Array<{ name: string; data: Buffer; type: string }> = [];
    if (merchant.logoKey) {
      const data = await this.storage.get(merchant.logoKey).catch(() => null);
      if (data && data.length < 2 * 1024 * 1024) assets.push({ name: `logo.${merchant.logoKey.split('.').pop() ?? 'webp'}`, data, type: merchant.logoKey.endsWith('.png') ? 'image/png' : 'image/webp' });
    }
    const html = await this.html(d, assets[0] ?? null);
    const seller = d.seller as unknown as PartySnapshot;
    const customer = d.customer as unknown as PartySnapshot;
    const type = DOCUMENT_TYPES[d.type as EDocumentType]?.label ?? d.type;
    const fallback = [
      `${seller.name} - ${seller.idType} ${seller.idNumber}${seller.dv !== undefined ? `-${seller.dv}` : ''}`,
      `${type} No. ${d.fullNumber}`,
      `Fecha: ${d.issueDate?.toISOString().slice(0, 19) ?? ''}`,
      `Adquiriente: ${customer.name} - ${customer.idType} ${customer.idNumber}`,
      '',
      ...(d.lines as unknown as InvoiceLineResult[]).slice(0, 30).map((l) => `${l.quantity} x ${l.description.slice(0, 50)}  base ${money(l.base)}  imp ${money(l.tax)}  total ${money(l.gross)}`),
      '',
      `Subtotal: ${money(Number(d.lineExtension))}  IVA: ${money(Number(d.ivaTotal))}  INC: ${money(Number(d.incTotal))}`,
      `TOTAL: ${money(Number(d.payable))}`,
      `CUFE/CUDE: ${(d.cufe ?? '').slice(0, 48)}`,
      `           ${(d.cufe ?? '').slice(48)}`,
      `Proveedor: ${d.providerName ?? ''}`,
    ];
    const { pdf } = await this.pdf.renderHtml(html, fallback, assets);
    const year = (d.issueDate ?? d.createdAt).getUTCFullYear();
    const key = `m/${requireMerchantId()}/einvoices/${year}/${d.id}.pdf`;
    await this.storage.put(key, pdf, 'application/pdf');
    await this.prisma.db.electronicDocument.update({ where: { id: d.id }, data: { pdfKey: key } });
    return key;
  }

  async pdfUrl(id: string) {
    const key = await this.ensurePdf(id);
    return { url: await this.storage.signedUrl(key, 'private'), expiresIn: 300 };
  }

  async xmlUrl(id: string) {
    const d = await this.find(id);
    if (!d.xmlKey) throw new ConflictException({ message: 'El XML aún no está disponible: el documento no se ha enviado al proveedor', code: 'DOCUMENT_NOT_SENT' });
    return { url: await this.storage.signedUrl(d.xmlKey, 'private'), expiresIn: 300 };
  }

  // ───────────── Enlaces firmados de corta duración (WhatsApp/Chat) ─────────────

  private linkSecret() {
    return `${env().JWT_ACCESS_SECRET}:einvoice-link`;
  }

  linkToken(merchantId: string, documentId: string, kind: 'pdf' | 'xml', now = Date.now()) {
    const payload = Buffer.from(JSON.stringify({ m: merchantId, d: documentId, k: kind, e: now + LINK_TTL_MS })).toString('base64url');
    return `${payload}.${this.crypto.hmac(this.linkSecret(), payload)}`;
  }

  verifyLink(token: string): { merchantId: string; documentId: string; kind: 'pdf' | 'xml' } | null {
    if (!/^[A-Za-z0-9_-]{20,400}\.[a-f0-9]{64}$/.test(token)) return null;
    const [payload, sig] = token.split('.') as [string, string];
    if (!this.crypto.safeEqual(sig, this.crypto.hmac(this.linkSecret(), payload))) return null;
    try {
      const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { m: string; d: string; k: 'pdf' | 'xml'; e: number };
      if (typeof p.e !== 'number' || p.e < Date.now()) return null;
      return { merchantId: p.m, documentId: p.d, kind: p.k === 'xml' ? 'xml' : 'pdf' };
    } catch {
      return null;
    }
  }

  publicLink(documentId: string) {
    return `${env().APP_URL}/api/public/einvoices/${this.linkToken(requireMerchantId(), documentId, 'pdf')}`;
  }

  // ───────────── Entrega ─────────────

  /** Envía PDF + XML por correo y/o el enlace por el chat del cliente. */
  async send(dOrId: ElectronicDocument | string, opts: { email?: string; chat?: boolean }) {
    const d = typeof dOrId === 'string' ? await this.find(dOrId) : dOrId;
    if (!['ACCEPTED', 'VOIDED'].includes(d.status)) throw new ConflictException({ message: 'Solo se envían documentos aceptados por la DIAN', code: 'DOCUMENT_NOT_ACCEPTED' });
    const customer = d.customer as unknown as PartySnapshot;
    const result: { email: { sent: boolean; to?: string; reason?: string }; chat: { sent: boolean; conversationId?: string; reason?: string } } = { email: { sent: false }, chat: { sent: false } };
    const type = DOCUMENT_TYPES[d.type as EDocumentType]?.label ?? d.type;
    const seller = d.seller as unknown as PartySnapshot;
    const to = opts.email ?? (opts.chat ? undefined : customer.email || undefined);
    if (opts.email !== undefined || !opts.chat) {
      if (!to) result.email = { sent: false, reason: 'El cliente no tiene correo de facturación' };
      else {
        const pdfKey = await this.ensurePdf(d.id);
        const [pdf, xml] = await Promise.all([this.storage.get(pdfKey), d.xmlKey ? this.storage.get(d.xmlKey) : Promise.resolve(null)]);
        if (!pdf) throw new ConflictException('No se encontró el PDF del documento');
        const attachments = [{ filename: `${d.fullNumber}.pdf`, content: pdf, contentType: 'application/pdf' }];
        if (xml) attachments.push({ filename: `${d.fullNumber}.xml`, content: xml, contentType: 'application/xml' });
        const sellerName = seller.tradeName ?? seller.name;
        const content = {
          title: `${type} ${d.fullNumber}`,
          preheader: `${sellerName} te envía la ${type.toLowerCase()} por ${cop(d.payable)}.`,
          greeting: `Hola ${customer.name},`,
          paragraphs: [`${sellerName} te envía tu ${type.toLowerCase()}. ¡Gracias por tu compra!`],
          details: [
            { label: 'Documento', value: `${type} ${d.fullNumber}` },
            { label: 'Valor total', value: cop(d.payable) },
            { label: d.type === 'INVOICE' ? 'CUFE' : 'CUDE', value: d.cufe ?? '' },
          ],
          note: 'Adjuntamos la representación gráfica (PDF) y el archivo XML. Consérvalos para tu contabilidad.',
          sender: sellerName,
          brand: await this.brand.current({ name: sellerName, legalId: seller.idNumber ? `${seller.idType} ${seller.idNumber}${seller.dv !== undefined && seller.dv !== null ? `-${seller.dv}` : ''}` : null }),
        };
        try {
          await this.mail.sendWithAttachments(to, `${type} ${d.fullNumber} de ${sellerName}`, content, attachments);
          result.email = { sent: true, to };
        } catch (e) {
          this.logger.warn(`Correo de ${d.fullNumber} falló: ${(e as Error).message}`);
          result.email = { sent: false, to, reason: 'No se pudo enviar el correo. Intenta de nuevo más tarde.' };
        }
      }
    }
    if (opts.chat) {
      const conv = d.customerId ? await this.prisma.db.conversation.findFirst({ where: { customerId: d.customerId }, orderBy: { lastMessageAt: 'desc' }, select: { id: true } }) : null;
      if (!conv) result.chat = { sent: false, reason: 'El cliente no tiene una conversación en el Chat Center' };
      else {
        try {
          await this.chat.reply(conv.id, { text: `Hola ${customer.name.split(' ')[0]}, aquí está tu ${type.toLowerCase()} No. ${d.fullNumber} por ${cop(d.payable)}: ${this.publicLink(d.id)} (enlace válido por 72 horas).` }, 'SYSTEM');
          result.chat = { sent: true, conversationId: conv.id };
        } catch (e) {
          result.chat = { sent: false, conversationId: conv.id, reason: (e as Error).message.slice(0, 200) };
        }
      }
    }
    await this.audit.log('einvoicing.send', 'ElectronicDocument', d.id, null, { email: result.email.sent ? 'enviado' : result.email.reason ?? null, chat: result.chat.sent });
    return result;
  }

  assertEmail(email?: string) {
    if (email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Correo inválido');
  }
}
