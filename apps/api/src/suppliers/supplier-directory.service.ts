import { Injectable } from '@nestjs/common';
import { thirdPartyDv } from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { requireMerchantId } from '../common/context';
import { PrismaService } from '../prisma/prisma.service';

/** NIT sin dígito de verificación ni separadores ("900.123.456-7" → "900123456"). */
export const nitDigits = (s?: string | null) => (s ?? '').split('-')[0]!.replace(/\D/g, '');

/**
 * Una sola lista de proveedores. Inventario (Supplier: entradas de mercancía) y Compras
 * (AccountingThirdParty con rol SUPPLIER: facturas, pagos, retenciones) son dos caras del mismo
 * proveedor, enlazadas 1 a 1 por `AccountingThirdParty.supplierId`:
 *  - un proveedor de inventario con NIT tiene su tercero (se enlaza con el existente por NIT o se crea);
 *  - un tercero proveedor tiene su proveedor de inventario (se enlaza por NIT o se crea);
 *  - nombre, teléfono, correo y estado (activo/eliminado) se copian al otro lado al editar.
 * Idempotente y serializado por comercio (candado de Postgres). Nunca borra registros con historia.
 */
@Injectable()
export class SupplierDirectoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Reconciliación completa (se llama al listar en Inventario o Compras y tras crear/editar). */
  async sync(): Promise<{ linked: number; created: number }> {
    const merchantId = requireMerchantId();
    const stats = { linked: 0, created: 0 };
    await this.prisma.tx(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`suppliers:${merchantId}`}))`;
      // 1) Inventario → Compras.
      const linkedSupplierIds = new Set(
        (await tx.accountingThirdParty.findMany({ where: { supplierId: { not: null } }, select: { supplierId: true } })).map((t) => t.supplierId!),
      );
      const suppliers = await tx.supplier.findMany({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, take: 2000 });
      for (const s of suppliers) {
        if (linkedSupplierIds.has(s.id)) continue;
        const nit = nitDigits(s.nit);
        if (nit.length < 5) continue; // sin NIT no puede ser tercero contable: se completa en Compras
        const tp = await tx.accountingThirdParty.findFirst({ where: { docType: 'NIT', docNumber: nit } });
        if (tp?.supplierId) continue; // ese NIT ya está enlazado a otro proveedor de inventario (duplicado)
        if (tp) {
          await tx.accountingThirdParty.update({ where: { id: tp.id }, data: { supplierId: s.id, roles: tp.roles.includes('SUPPLIER') ? tp.roles : [...tp.roles, 'SUPPLIER'] } });
          stats.linked++;
        } else {
          await tx.accountingThirdParty.create({
            data: { docType: 'NIT', docNumber: nit, dv: thirdPartyDv('NIT', nit), personType: 'JURIDICA', name: s.name.slice(0, 200), roles: ['SUPPLIER'], responsibilities: [], email: s.email, phone: s.phone, supplierId: s.id } as never,
          });
          stats.created++;
        }
        linkedSupplierIds.add(s.id);
      }
      // 2) Compras → Inventario.
      const orphans = await tx.accountingThirdParty.findMany({ where: { roles: { has: 'SUPPLIER' }, supplierId: null }, orderBy: { createdAt: 'asc' }, take: 2000 });
      for (const t of orphans) {
        const match = suppliers.find((s) => !linkedSupplierIds.has(s.id) && t.docType === 'NIT' && nitDigits(s.nit) === t.docNumber);
        const supplierId = match
          ? match.id
          : (
              await tx.supplier.create({
                data: { name: t.name.slice(0, 80), nit: t.docType === 'NIT' ? (t.dv !== null ? `${t.docNumber}-${t.dv}` : t.docNumber) : null, phone: t.phone, email: t.email, deletedAt: t.active ? null : new Date() } as never,
              })
            ).id;
        await tx.accountingThirdParty.update({ where: { id: t.id }, data: { supplierId } });
        linkedSupplierIds.add(supplierId);
        if (match) stats.linked++;
        else stats.created++;
      }
    });
    if (stats.linked || stats.created) await this.audit.log('suppliers.sync', 'Supplier', null, null, stats);
    return stats;
  }

  /** Tras editar en Inventario: copia nombre, contacto y estado al tercero (el NIT se corrige en Compras). */
  async fromSupplier(supplierId: string) {
    await this.sync();
    const [s, tp] = await Promise.all([this.prisma.db.supplier.findFirst({ where: { id: supplierId } }), this.prisma.db.accountingThirdParty.findFirst({ where: { supplierId } })]);
    if (!s || !tp) return;
    const onlySupplier = tp.roles.every((r) => r === 'SUPPLIER');
    await this.prisma.db.accountingThirdParty.update({
      where: { id: tp.id },
      data: { name: s.name, phone: s.phone ?? tp.phone, email: s.email ?? tp.email, ...(onlySupplier ? { active: !s.deletedAt } : {}) },
    });
  }

  /** Tras crear o editar en Compras: crea o actualiza su proveedor de inventario. */
  async fromThirdParty(thirdPartyId: string) {
    await this.sync();
    const tp = await this.prisma.db.accountingThirdParty.findFirst({ where: { id: thirdPartyId } });
    if (!tp?.supplierId) return;
    await this.prisma.db.supplier.updateMany({
      where: { id: tp.supplierId },
      data: {
        name: (tp.tradeName || tp.name).slice(0, 80),
        phone: tp.phone,
        email: tp.email,
        ...(tp.docType === 'NIT' ? { nit: tp.dv !== null ? `${tp.docNumber}-${tp.dv}` : tp.docNumber } : {}),
        deletedAt: tp.active && tp.roles.includes('SUPPLIER') ? null : new Date(),
      },
    });
  }
}
