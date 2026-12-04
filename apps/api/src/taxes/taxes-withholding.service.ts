import { Injectable, Logger } from '@nestjs/common';
import {
  CERTIFICATE_CONTENT,
  CERTIFICATE_ISSUE_RULES,
  CERTIFICATE_SIGNATURE_NOTE,
  certificateRange,
  certificateSendSchema,
  daysBetween,
  fillForm,
  formatCOP,
  parseTaxPeriod,
  previousTaxPeriod,
  reteIvaWindow,
  retentionKey,
  TAX_DISCLAIMER,
  TAX_MESSAGES,
  taxPeriodEnded,
  taxPeriodFor,
  WITHHOLDING_CONCEPTS,
  type PurchaseWithholding,
} from '@vendeya/shared';
import { bogotaDay, dayStart } from '../accounting/accounting.util';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { MerchantBrandService } from '../mail/merchant-brand.service';
import { MailService } from '../mail/mail.service';
import { PdfService } from '../orders/pdf.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { formHtml, formLines, renderPdf, simpleHtml, workbook } from './taxes-docs';
import { TaxLedgerService } from './taxes-ledger.service';
import { TaxParamsService } from './taxes-params.service';
import { TaxProfileService, type ResolvedTaxProfile } from './taxes-profile.service';
import { dbDay, periodDates, periodOrFail, taxBad, taxNotFound } from './taxes.util';

type CertLine = { date: string; document: string; concept: string; label: string; base: number; rate: number | null; amount: number; iva?: number };

/**
 * Retención en la fuente practicada (formulario 350 mensual, conciliado con 2365/2367), certificados a proveedores
 * (retención anual y ReteIVA por bimestre, expedición automática y por correo) y retenciones que te practicaron.
 */
@Injectable()
export class TaxWithholdingService {
  private readonly logger = new Logger('Taxes');

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: TaxLedgerService,
    private readonly params: TaxParamsService,
    private readonly profile: TaxProfileService,
    private readonly pdf: PdfService,
    private readonly mail: MailService,
    private readonly brand: MerchantBrandService,
    private readonly audit: AuditService,
  ) {}

  private read<T>(fn: (tx: Tx) => Promise<T>) {
    return this.prisma.tx(fn, { timeout: 60_000, maxWait: 20_000 });
  }

  // ───────────── Liquidación mensual (formulario 350) ─────────────

  async liquidation(key: string) {
    const p = periodOrFail(key, ['MONTH']);
    const r = periodDates(p);
    const profile = await this.profile.resolved();
    const [items, liabilities, settings] = await Promise.all([
      this.read((tx) => this.ledger.withholdingItems(tx, r.gte, r.lt)),
      this.read((tx) => this.ledger.withholdingLiabilities(tx, r.gte, r.lt)),
      this.prisma.db.accountingSettings.findFirst({ select: { startDate: true } }),
    ]);
    const values: Record<string, number> = {};
    const add = (k: string, v: number) => (values[k] = (values[k] ?? 0) + v);
    const byConcept = new Map<string, { kind: string; concept: string; label: string; base: number; amount: number; annulled: number }>();
    let reteIca = 0;
    for (const it of items)
      for (const row of it.rows) {
        if (row.kind === 'RETEICA') {
          reteIca += row.amount;
          continue;
        }
        const k = `${row.kind}|${row.concept}`;
        const g = byConcept.get(k) ?? { kind: row.kind, concept: row.concept, label: row.kind === 'RETEIVA' ? 'ReteIVA a responsables de IVA' : (WITHHOLDING_CONCEPTS[row.concept as keyof typeof WITHHOLDING_CONCEPTS]?.label ?? 'Otros pagos sujetos a retención'), base: 0, amount: 0, annulled: 0 };
        if (row.annulled) g.annulled += -row.amount;
        else {
          g.base += row.base;
          g.amount += row.amount;
        }
        byConcept.set(k, g);
        if (row.kind === 'RETEFUENTE') {
          if (row.annulled) add('rf.anuladas', -row.amount);
          else {
            add(retentionKey(row.concept, 'base'), row.base);
            add(retentionKey(row.concept, 'valor'), row.amount);
          }
        } else if (row.annulled) add('reteiva.anuladas', -row.amount);
        else {
          add('reteiva.base', row.base);
          add('reteiva.responsables.valor', row.amount);
        }
      }
    const retefuente = items.reduce((s, i) => s + i.ledger.retefuente, 0);
    const reteiva = items.reduce((s, i) => s + i.ledger.reteiva, 0);
    values['rf.total'] = retefuente;
    values['reteiva.total'] = reteiva;
    values.total = retefuente + reteiva;
    const def = await this.params.formFor('350', p.months[0]!);
    const casillas = fillForm(def, values);
    const c = (n: number) => casillas.find((x) => x.number === n)?.value ?? 0;
    const liabilityTotal = liabilities.reduce((s, l) => s + l.amount, 0);
    const gapsFrom = settings?.startDate && settings.startDate > r.gte ? settings.startDate : r.gte;
    const gaps = gapsFrom < r.lt ? await this.read((tx) => this.ledger.postingGaps(tx, gapsFrom, r.lt, 'RETENCION')) : { pendingPostings: 0, unpostedSalesDocuments: 0, unpostedPurchases: 0 };
    const docDifferences = items.filter((i) => i.difference !== 0).map((i) => ({ voucherId: i.voucherId, voucher: i.voucher, description: i.description, document: i.document, ledger: i.ledger, difference: i.difference, links: i.links }));
    const conceptTotal = [...byConcept.values()].reduce((s, g) => s + g.amount - g.annulled, 0);
    const messages: string[] = [];
    if (gaps.pendingPostings) messages.push(`${gaps.pendingPostings} movimiento(s) del mes no se pudieron contabilizar: revísalos antes de declarar.`);
    if (gaps.unpostedPurchases) messages.push(`${gaps.unpostedPurchases} compra(s) o gasto(s) del mes aún no están en la contabilidad.`);
    if (docDifferences.length) messages.push(`${docDifferences.length} comprobante(s) tienen retenciones distintas a las de su documento.`);
    if (items.some((i) => !i.sourceType)) messages.push('Hay retenciones registradas a mano: el concepto se tomó de la cuenta contable.');
    if (reteIca) messages.push(`La ReteICA practicada (${formatCOP(reteIca)}) no va en el formulario 350: se declara al municipio.`);
    const declaration = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation: 'RETENCION', period: p.key } });
    const due = await this.params.dueDate('RETENCION', p.key, profile);
    const ended = taxPeriodEnded(p.key, bogotaDay(new Date()));
    return {
      obligation: 'RETENCION' as const,
      period: p.key,
      label: p.label,
      from: p.from,
      to: p.to,
      ended,
      estimated: !ended,
      estimatedNote: ended ? null : TAX_MESSAGES.PERIOD_NOT_ENDED,
      /** Sin operaciones sujetas a retención no hay que presentar (art. 1.6.1.13.2.33 par. 5 DUR). */
      required: values.total !== 0 || items.length > 0,
      dueDate: due?.dueDate ?? null,
      dueDateVerified: due?.verified ?? false,
      totals: { retefuente, reteiva, total: retefuente + reteiva, reteIcaInformative: reteIca },
      byConcept: [...byConcept.values()].sort((a, b) => a.kind.localeCompare(b.kind) || b.amount - a.amount),
      result: { toPay: c(87), totalRetenciones: c(85) },
      values,
      form: { form: '350', version: def.version, name: def.name, verified: def.verified, rounding: def.rounding, source: def.source, notes: def.notes ?? null, casillas },
      details: items,
      liabilities,
      reconciliation: {
        ledger: { retefuente, reteiva, liabilities: liabilityTotal },
        liquidation: { total: conceptTotal },
        unexplained: retefuente + reteiva - conceptTotal,
        gaps,
        documentDifferences: docDifferences,
        balanced: retefuente + reteiva - conceptTotal === 0 && liabilityTotal === retefuente + reteiva,
        complete: retefuente + reteiva - conceptTotal === 0 && !gaps.pendingPostings && !gaps.unpostedPurchases && !docDifferences.length,
        messages,
      },
      declaration: declaration ? { id: declaration.id, status: declaration.status, formNumber: declaration.formNumber, filedAt: dbDay(declaration.filedAt), amountDue: declaration.amountDue, paidAt: dbDay(declaration.paidAt) } : null,
      profile: { nit: profile.nit, dv: profile.dv, name: profile.name, withholdingAgent: profile.withholdingAgent, reteIvaAgent: profile.reteIvaAgent },
      disclaimer: TAX_DISCLAIMER,
    };
  }

  async pdfFile(key: string) {
    const l = await this.liquidation(key);
    const h = {
      title: `Formulario 350 — Retenciones ${l.label}`,
      subtitle: `${l.profile.name} · NIT ${l.profile.nit ?? 'sin NIT'}${l.profile.dv !== null ? `-${l.profile.dv}` : ''}`,
      rows: [
        ['Periodo', `${l.from} a ${l.to}`],
        ['Vence', l.dueDate ?? 'Sin fecha en el calendario'],
        ['Versión del formulario', `${l.form.version}${l.form.verified ? '' : ' (por validar)'}`],
        ['Total retenciones más sanciones (casilla 87)', formatCOP(l.result.toPay)],
      ] as Array<[string, string]>,
    };
    const notes = [...l.reconciliation.messages, ...(l.estimatedNote ? [l.estimatedNote] : [])];
    return { buffer: await renderPdf(this.pdf, formHtml(h, l.form.casillas, notes), formLines(h, l.form.casillas, notes)), name: `formulario-350-${l.period}` };
  }

  async xlsxFile(key: string) {
    const l = await this.liquidation(key);
    const buffer = await workbook([
      { name: 'Formulario 350', title: `Formulario 350 — Retenciones ${l.label}`, header: ['Casilla', 'Sección', 'Concepto', 'Valor'], rows: l.form.casillas.map((c) => [c.number, c.section, c.label, c.value]), widths: [9, 36, 70, 18] },
      { name: 'Por concepto', header: ['Tipo', 'Concepto', 'Base', 'Retenido', 'Anulado'], rows: l.byConcept.map((g) => [g.kind, g.label, g.base, g.amount, g.annulled]) },
      {
        name: 'Detalle',
        header: ['Fecha', 'Comprobante', 'Proveedor', 'Descripción', 'Tipo', 'Concepto', 'Base', 'Tarifa %', 'Valor'],
        rows: l.details.flatMap((i) => i.rows.map((r) => [i.date, i.voucher, i.thirdPartyName ?? '', i.description, r.kind, r.label, r.base, r.rate ?? '', r.amount])),
        widths: [12, 12, 30, 40, 12, 30, 14, 10, 14],
      },
    ]);
    return { buffer, name: `formulario-350-${l.period}` };
  }

  // ───────────── Certificados ─────────────

  /** Retenciones practicadas a un proveedor en el rango (documentos de compra, menos notas crédito). */
  private async certificateLines(tx: Tx, thirdPartyId: string, kind: 'RETEFUENTE' | 'RETEIVA', gte: Date, lt: Date): Promise<CertLine[]> {
    const out: CertLine[] = [];
    const invoices = await tx.purchaseInvoice.findMany({ where: { thirdPartyId, status: { not: 'VOIDED' }, issueDate: { gte, lt } }, orderBy: { issueDate: 'asc' } });
    for (const inv of invoices)
      for (const w of (inv.withholdings ?? []) as PurchaseWithholding[]) {
        if (w.kind !== kind || !w.amount) continue;
        out.push({ date: bogotaDay(inv.issueDate), document: inv.supplierInvoiceNumber ?? (inv.type === 'EXPENSE' ? 'Gasto' : 'Compra'), concept: w.concept ?? kind, label: w.label, base: kind === 'RETEIVA' ? inv.subtotal - inv.discountTotal : w.base, rate: w.rate, amount: w.amount, ...(kind === 'RETEIVA' ? { iva: w.base } : {}) });
      }
    const notes = await tx.purchaseCreditNote.findMany({ where: { thirdPartyId, issueDate: { gte, lt } } });
    for (const n of notes)
      for (const w of (n.withholdings ?? []) as PurchaseWithholding[]) {
        if (w.kind !== kind || !w.amount) continue;
        out.push({ date: bogotaDay(n.issueDate), document: `Nota crédito ${n.supplierNoteNumber}`, concept: w.concept ?? kind, label: `Reverso ${w.label}`, base: -(kind === 'RETEIVA' ? n.subtotal : w.base), rate: w.rate, amount: -w.amount, ...(kind === 'RETEIVA' ? { iva: -w.base } : {}) });
      }
    return out;
  }

  /** Proveedores con retenciones en un periodo (para la lista de certificados). */
  async certificateCandidates(kind: 'RETEFUENTE' | 'RETEIVA', period: string) {
    const range = certificateRange(period);
    if (!range) taxBad('Periodo inválido para el certificado (AAAA, AAAA-MM o AAAA-B1…B6)', 'INVALID_PERIOD');
    const gte = dayStart(range.from);
    const lt = dayStart(range.toExclusive);
    return this.read(async (tx) => {
      const invoices = await tx.purchaseInvoice.findMany({ where: { status: { not: 'VOIDED' }, issueDate: { gte, lt } }, select: { thirdPartyId: true, withholdings: true } });
      const totals = new Map<string, number>();
      for (const inv of invoices) for (const w of (inv.withholdings ?? []) as PurchaseWithholding[]) if (w.kind === kind && w.amount) totals.set(inv.thirdPartyId, (totals.get(inv.thirdPartyId) ?? 0) + w.amount);
      const tps = totals.size ? await tx.accountingThirdParty.findMany({ where: { id: { in: [...totals.keys()] } }, select: { id: true, name: true, docType: true, docNumber: true, dv: true, email: true } }) : [];
      const logs = totals.size ? await tx.taxCertificateLog.findMany({ where: { kind, period, thirdPartyId: { in: [...totals.keys()] }, action: { in: ['EMAIL', 'AUTO_EMAIL'] } }, orderBy: { createdAt: 'desc' } }) : [];
      return tps
        .map((t) => ({ thirdPartyId: t.id, name: t.name, document: `${t.docNumber}${t.docType === 'NIT' && t.dv !== null ? `-${t.dv}` : ''}`, email: t.email, total: totals.get(t.id) ?? 0, lastSentAt: logs.find((l) => l.thirdPartyId === t.id)?.createdAt ?? null, lastSentTo: logs.find((l) => l.thirdPartyId === t.id)?.sentTo ?? null }))
        .sort((a, b) => b.total - a.total);
    });
  }

  async certificate(q: { thirdPartyId?: string; kind?: string; period?: string }) {
    const dto = certificateSendSchema.omit({ to: true }).parse({ thirdPartyId: q.thirdPartyId, kind: q.kind, period: q.period });
    const range = certificateRange(dto.period)!;
    if (!range) taxBad('Periodo inválido', 'INVALID_PERIOD');
    const profile = await this.profile.resolved();
    return this.read(async (tx) => {
      const tp = await tx.accountingThirdParty.findFirst({ where: { id: dto.thirdPartyId } });
      if (!tp) taxNotFound('No encontramos ese proveedor', 'THIRD_PARTY_NOT_FOUND');
      const lines = await this.certificateLines(tx, tp.id, dto.kind, dayStart(range.from), dayStart(range.toExclusive));
      const byConcept = new Map<string, { concept: string; label: string; base: number; rate: number | null; amount: number; iva: number }>();
      for (const l of lines) {
        const k = `${l.concept}|${l.rate ?? ''}`;
        const g = byConcept.get(k) ?? { concept: l.concept, label: l.label.replace(/^Reverso /, ''), base: 0, rate: l.rate, amount: 0, iva: 0 };
        g.base += l.base;
        g.amount += l.amount;
        g.iva += l.iva ?? 0;
        byConcept.set(k, g);
      }
      return {
        kind: dto.kind,
        period: dto.period,
        periodLabel: range.label,
        year: range.year,
        issuedAt: bogotaDay(new Date()),
        city: profile.city,
        agent: { name: profile.name, nit: profile.nit, dv: profile.dv, address: profile.address },
        withheld: { id: tp.id, name: tp.name, docType: tp.docType, docNumber: tp.docNumber, dv: tp.dv, email: tp.email },
        concepts: [...byConcept.values()],
        lines,
        total: lines.reduce((s, l) => s + l.amount, 0),
        totalBase: lines.reduce((s, l) => s + l.base, 0),
        requiredContent: CERTIFICATE_CONTENT[dto.kind],
        issueRule: CERTIFICATE_ISSUE_RULES[dto.kind],
        signatureNote: CERTIFICATE_SIGNATURE_NOTE,
        missing: [...(!profile.nit ? ['NIT del agente retenedor'] : []), ...(!profile.address ? ['Dirección del agente retenedor'] : []), ...(!profile.city ? ['Ciudad donde se consignó la retención'] : [])],
      };
    });
  }

  private async certificatePdf(c: Awaited<ReturnType<TaxWithholdingService['certificate']>>) {
    const title = c.kind === 'RETEFUENTE' ? 'Certificado de retención en la fuente' : 'Certificado de retención de IVA (ReteIVA)';
    const doc = (n: string | null, dv: number | null) => `${n ?? 'sin NIT'}${dv !== null && dv !== undefined ? `-${dv}` : ''}`;
    const head: Array<[string, string]> = [
      [c.kind === 'RETEFUENTE' ? 'Año gravable' : 'Periodo', c.kind === 'RETEFUENTE' ? String(c.year) : c.periodLabel],
      ['Ciudad donde se consignó la retención', c.city ?? 'Sin registrar'],
      ['Agente retenedor', `${c.agent.name} · NIT ${doc(c.agent.nit, c.agent.dv)}`],
      ['Dirección del agente retenedor', c.agent.address ?? 'Sin registrar'],
      ['Persona a quien se le practicó la retención', `${c.withheld.name} · ${c.withheld.docType} ${doc(c.withheld.docNumber, c.withheld.docType === 'NIT' ? c.withheld.dv : null)}`],
      ['Fecha de expedición', c.issuedAt],
    ];
    const header = c.kind === 'RETEFUENTE' ? ['Concepto del pago', 'Monto sujeto a retención', 'Tarifa %', 'Valor retenido'] : ['Concepto', 'Monto de la operación (sin IVA)', 'IVA generado', 'Tarifa %', 'Valor retenido'];
    const rows = c.concepts.map((g) => (c.kind === 'RETEFUENTE' ? [g.label, formatCOP(g.base), String(g.rate ?? ''), formatCOP(g.amount)] : [g.label, formatCOP(g.base), formatCOP(g.iva), String(g.rate ?? ''), formatCOP(g.amount)]));
    rows.push(c.kind === 'RETEFUENTE' ? ['Total', formatCOP(c.totalBase), '', formatCOP(c.total)] : ['Total', formatCOP(c.totalBase), formatCOP(c.concepts.reduce((s, g) => s + g.iva, 0)), '', formatCOP(c.total)]);
    const html = simpleHtml(title, c.periodLabel, [{ rows: head }, { heading: 'Retenciones practicadas', table: { header, rows } }, { text: c.signatureNote }], `Norma: ${c.issueRule.source}. Generado por VendeYa.`);
    const lines = [title.toUpperCase(), c.periodLabel, '', ...head.map(([k, v]) => `${k}: ${v}`), '', header.join(' | '), ...rows.map((r) => r.join(' | ')), '', c.signatureNote, `Norma: ${c.issueRule.source}`];
    const buffer = await renderPdf(this.pdf, html, lines);
    return { buffer, name: `certificado-${c.kind === 'RETEFUENTE' ? 'retencion' : 'reteiva'}-${c.period}-${c.withheld.docNumber}` };
  }

  async certificateFile(q: { thirdPartyId?: string; kind?: string; period?: string }) {
    const c = await this.certificate(q);
    const file = await this.certificatePdf(c);
    await this.prisma.db.taxCertificateLog.create({ data: { thirdPartyId: c.withheld.id, kind: c.kind, period: c.period, action: 'DOWNLOAD', total: c.total, userId: ctx().userId ?? null } as never });
    await this.audit.log('taxes.certificate_download', 'AccountingThirdParty', c.withheld.id, null, { kind: c.kind, period: c.period, total: c.total });
    return file;
  }

  /** Envía el certificado por correo (servicio de correo existente). Auditado. */
  async sendCertificate(body: unknown, opts: { auto?: boolean; dedupeKey?: string } = {}) {
    const dto = certificateSendSchema.parse(body);
    const c = await this.certificate(dto);
    const to = dto.to ?? c.withheld.email;
    if (!to) taxBad(TAX_MESSAGES.NO_EMAIL, 'NO_EMAIL');
    if (!c.lines.length) taxBad('No hay retenciones de ese tipo para este proveedor en el periodo', 'NO_WITHHOLDINGS');
    if (opts.dedupeKey) {
      const r = await this.prisma.db.taxCertificateLog.createMany({ data: [{ thirdPartyId: c.withheld.id, kind: c.kind, period: c.period, action: 'AUTO_EMAIL', sentTo: to, total: c.total, dedupeKey: opts.dedupeKey } as never], skipDuplicates: true });
      if (!r.count) return { sent: false, duplicate: true, to };
    }
    const file = await this.certificatePdf(c);
    const kindLabel = c.kind === 'RETEFUENTE' ? 'retención en la fuente' : 'retención de IVA';
    await this.mail.sendWithAttachments(
      to,
      `Certificado de ${kindLabel} ${c.periodLabel} — ${c.agent.name}`,
      {
        title: `Certificado de ${kindLabel}`,
        preheader: `${c.periodLabel} · ${formatCOP(c.total)}`,
        greeting: `Hola ${c.withheld.name},`,
        paragraphs: [`Te enviamos el certificado de ${kindLabel} de ${c.periodLabel}. Lo encuentras adjunto en PDF; consérvalo para tu declaración.`],
        details: [
          { label: 'Periodo', value: c.periodLabel },
          { label: 'Valor retenido', value: formatCOP(c.total) },
          { label: 'Agente retenedor', value: c.agent.name },
          { label: 'NIT', value: `${c.agent.nit ?? ''}${c.agent.dv !== null ? `-${c.agent.dv}` : ''}` },
        ],
        sender: c.agent.name,
        brand: await this.brand.current({ name: c.agent.name, legalId: c.agent.nit ? `NIT ${c.agent.nit}${c.agent.dv !== null ? `-${c.agent.dv}` : ''}` : null }),
      },
      [{ filename: `${file.name}.pdf`, content: file.buffer, contentType: 'application/pdf' }],
    );
    if (!opts.dedupeKey) await this.prisma.db.taxCertificateLog.create({ data: { thirdPartyId: c.withheld.id, kind: c.kind, period: c.period, action: 'EMAIL', sentTo: to, total: c.total, userId: ctx().userId ?? null } as never });
    await this.audit.log(opts.auto ? 'taxes.certificate_auto_sent' : 'taxes.certificate_sent', 'AccountingThirdParty', c.withheld.id, null, { kind: c.kind, period: c.period, to, total: c.total });
    return { sent: true, to, total: c.total, kind: c.kind, period: c.period };
  }

  async certificateLog(thirdPartyId?: string) {
    const rows = await this.prisma.db.taxCertificateLog.findMany({ where: thirdPartyId ? { thirdPartyId } : {}, orderBy: { createdAt: 'desc' }, take: 200 });
    // Nombre del proveedor para mostrar en el historial (el panel no tiene que adivinarlo).
    const ids = [...new Set(rows.map((r) => r.thirdPartyId).filter((x): x is string => !!x))];
    const parties = ids.length ? await this.prisma.db.accountingThirdParty.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const names = new Map(parties.map((t) => [t.id, t.name]));
    return rows.map((r) => ({ ...r, thirdPartyName: r.thirdPartyId ? (names.get(r.thirdPartyId) ?? null) : null }));
  }

  /**
   * Expedición automática (trabajo diario del worker): ReteIVA del bimestre anterior dentro de los 15 días siguientes
   * y retención en la fuente del año anterior entre enero y el plazo de marzo. Una sola vez por proveedor y periodo.
   */
  async autoCertificates(now = new Date(), profileIn?: ResolvedTaxProfile) {
    const profile = profileIn ?? (await this.profile.resolved());
    if (!profile.autoCertificates) return { sent: 0 };
    const today = bogotaDay(now);
    const jobs: Array<{ kind: 'RETEFUENTE' | 'RETEIVA'; period: string }> = [];
    if (profile.reteIvaAgent) {
      const prev = previousTaxPeriod(taxPeriodFor('IVA', today, 'BIMESTRAL'))!;
      const p = parseTaxPeriod(prev)!;
      const days = daysBetween(p.toExclusive, today);
      if (days >= 0 && days < CERTIFICATE_ISSUE_RULES.RETEIVA.daysAfterPeriod) jobs.push({ kind: 'RETEIVA', period: prev });
    }
    if (profile.withholdingAgent && Number(today.slice(5, 7)) <= CERTIFICATE_ISSUE_RULES.RETEFUENTE.deadlineMonth) jobs.push({ kind: 'RETEFUENTE', period: String(Number(today.slice(0, 4)) - 1) });
    let sent = 0;
    for (const j of jobs) {
      for (const cand of await this.certificateCandidates(j.kind, j.period)) {
        if (!cand.email || cand.total <= 0) continue;
        try {
          const r = await this.sendCertificate({ thirdPartyId: cand.thirdPartyId, kind: j.kind, period: j.period }, { auto: true, dedupeKey: `AUTO:${j.kind}:${j.period}:${cand.thirdPartyId}` });
          if (r.sent) sent++;
        } catch (e) {
          this.logger.warn(`Certificado automático ${j.kind} ${j.period} falló: ${(e as Error).message}`);
        }
      }
    }
    return { sent };
  }

  // ───────────── Retenciones que te practicaron ─────────────

  async suffered(period?: string) {
    const key = period ?? bogotaDay(new Date()).slice(0, 7);
    const range = /^\d{4}$/.test(key) ? { from: `${key}-01-01`, toExclusive: `${Number(key) + 1}-01-01`, label: `año ${key}` } : (() => {
      const p = periodOrFail(key);
      return { from: p.from, toExclusive: p.toExclusive, label: p.label };
    })();
    const entries = await this.read((tx) => this.ledger.sufferedEntries(tx, dayStart(range.from), dayStart(range.toExclusive)));
    const totals = { retefuente: 0, reteiva: 0, reteica: 0, total: 0 };
    const byCustomer = new Map<string, { thirdPartyId: string | null; name: string; document: string | null; retefuente: number; reteiva: number; reteica: number; total: number }>();
    for (const e of entries) {
      const k = e.kind === 'RETEFUENTE' ? 'retefuente' : e.kind === 'RETEIVA' ? 'reteiva' : 'reteica';
      totals[k] += e.amount;
      totals.total += e.amount;
      const id = e.thirdPartyId ?? '-';
      const g = byCustomer.get(id) ?? { thirdPartyId: e.thirdPartyId, name: e.thirdPartyName ?? 'Sin tercero', document: e.thirdPartyDocument, retefuente: 0, reteiva: 0, reteica: 0, total: 0 };
      g[k] += e.amount;
      g.total += e.amount;
      byCustomer.set(id, g);
    }
    return {
      period: key,
      label: range.label,
      from: range.from,
      to: bogotaDay(new Date(dayStart(range.toExclusive).getTime() - 1)),
      totals,
      byCustomer: [...byCustomer.values()].sort((a, b) => b.total - a.total),
      items: entries,
      usage: {
        retefuente: 'Anticipo del impuesto de renta: se resta en tu declaración de renta del año (arts. 367 y 373 E.T.). Pide el certificado a tu cliente.',
        reteiva: 'Se descuenta en la declaración de IVA (formulario 300, casilla 85) del periodo en que te la practicaron o en cualquiera de los dos siguientes (art. 1.6.1.6.6 DUR). VendeYa la incluye en el borrador del periodo.',
        reteica: 'Anticipo del ICA municipal: se resta en la declaración de industria y comercio de tu municipio (cada municipio fija sus reglas).',
      },
      ivaWindow: /^\d{4}-(B|C)/.test(key) ? reteIvaWindow(key) : null,
      disclaimer: TAX_DISCLAIMER,
    };
  }

  async sufferedXlsx(period?: string) {
    const r = await this.suffered(period);
    const buffer = await workbook([
      { name: 'Por cliente', title: `Retenciones que te practicaron — ${r.label}`, header: ['Cliente', 'Documento', 'Retención en la fuente', 'ReteIVA', 'ReteICA', 'Total'], rows: r.byCustomer.map((c) => [c.name, c.document ?? '', c.retefuente, c.reteiva, c.reteica, c.total]), widths: [36, 18, 20, 16, 16, 16] },
      { name: 'Detalle', header: ['Fecha', 'Comprobante', 'Cliente', 'Tipo', 'Cuenta', 'Valor', 'Descripción'], rows: r.items.map((i) => [i.date, i.voucher, i.thirdPartyName ?? '', i.kind, i.accountCode, i.amount, i.description]) },
    ]);
    return { buffer, name: `retenciones-sufridas-${r.period}` };
  }
}

