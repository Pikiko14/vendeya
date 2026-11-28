import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PartialType } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { maskPhone, normalizeColombianPhone } from '@vendeya/shared';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import ExcelJS from 'exceljs';
import { AuditService } from '../audit/audit.service';
import { ctx } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { PageQueryDto, pageArgs, paged } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class AddressDto {
  @Transform(trim) @IsString() @MaxLength(200) address: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) neighborhood?: string;
  @IsOptional() @IsString() @MaxLength(40) label?: string;
}

export class CustomerDto {
  @Transform(trim) @IsString() @Length(2, 80) name: string;
  @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/) phone: string;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string;
  @IsOptional() @IsString() @Matches(/^[0-9A-Za-z.-]{5,20}$/) document?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => AddressDto) addresses?: AddressDto[];
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) neighborhood?: string;
  @IsOptional() @IsUUID() priceListId?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) creditLimit?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) visitDays?: number[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(30, { each: true }) tags?: string[];
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsOptional() @IsUUID() locationId?: string | null;
}

export class UpdateCustomerDto extends PartialType(CustomerDto) {}

export class CustomerQueryDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(30) tag?: string;
  @IsOptional() @IsIn(['true', 'false']) marketing?: string;
  /** Ruta del vendedor: clientes con visita ese día (0 = domingo). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(6) visitDay?: number;
}

export class ConsentDto {
  @IsIn(['ORDER_DATA', 'MARKETING']) type: string;
  @IsBoolean() granted: boolean;
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
  ) {}

  async currentConsents(customerIds: string[]) {
    if (!customerIds.length) return new Map<string, { ORDER_DATA?: { granted: boolean; at: Date; source: string }; MARKETING?: { granted: boolean; at: Date; source: string } }>();
    const rows = await this.prisma.db.consent.findMany({ where: { customerId: { in: customerIds } }, orderBy: { createdAt: 'asc' } });
    const map = new Map<string, Record<string, { granted: boolean; at: Date; source: string }>>();
    for (const r of rows) {
      const m = map.get(r.customerId) ?? {};
      m[r.type] = { granted: r.granted, at: r.createdAt, source: r.source };
      map.set(r.customerId, m);
    }
    return map as never;
  }

  async list(q: CustomerQueryDto) {
    const { skip, take, page, pageSize } = pageArgs(q);
    const where: Prisma.CustomerWhereInput = { deletedAt: null, anonymizedAt: null, ...(q.tag ? { tags: { has: q.tag } } : {}), ...(q.visitDay !== undefined ? { visitDays: { has: q.visitDay } } : {}) };
    if (q.q) {
      const digits = q.q.replace(/\D/g, '');
      where.OR = [{ name: { contains: q.q, mode: 'insensitive' } }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [])];
    }
    const [rows, total] = await Promise.all([
      this.prisma.db.customer.findMany({
        where,
        skip,
        take,
        orderBy: { lastOrderAt: { sort: 'desc', nulls: 'last' } },
        select: { id: true, name: true, phone: true, neighborhood: true, tags: true, visitDays: true, ordersCount: true, totalSpent: true, lastOrderAt: true, priceListId: true, creditLimit: true, createdAt: true },
      }),
      this.prisma.db.customer.count({ where }),
    ]);
    const consents = await this.currentConsents(rows.map((r) => r.id));
    return paged(
      rows.map((r) => ({ ...r, avgTicket: r.ordersCount ? Math.round(r.totalSpent / r.ordersCount) : 0, marketingOptIn: !!(consents.get(r.id) as any)?.MARKETING?.granted })),
      total,
      page,
      pageSize,
    );
  }

  async get(id: string) {
    const c = await this.prisma.db.customer.findFirst({ where: { id, deletedAt: null } });
    if (!c) throw new NotFoundException('Cliente no encontrado');
    const [orders, consents, conversations] = await Promise.all([
      this.prisma.db.order.findMany({
        where: { customerId: id },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, number: true, status: true, total: true, createdAt: true, channel: true },
      }),
      this.prisma.db.consent.findMany({ where: { customerId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.db.conversation.findMany({ where: { customerId: id }, orderBy: { lastMessageAt: 'desc' }, take: 10, select: { id: true, status: true, lastMessageAt: true, channelId: true } }),
    ]);
    const { documentEnc, ...rest } = c;
    return {
      ...rest,
      document: documentEnc ? maskDoc(this.crypto.decrypt(documentEnc)) : null,
      avgTicket: c.ordersCount ? Math.round(c.totalSpent / c.ordersCount) : 0,
      orders,
      consents,
      conversations,
    };
  }

  private data(dto: Partial<CustomerDto>) {
    const { document, phone, tags, addresses, ...rest } = dto;
    const out: Record<string, unknown> = { ...rest };
    if (phone !== undefined) {
      const p = normalizeColombianPhone(phone);
      if (!p) throw new BadRequestException('Celular inválido');
      out.phone = p;
    }
    if (document !== undefined) out.documentEnc = document ? this.crypto.encrypt(document) : null;
    if (tags) out.tags = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];
    if (addresses) out.addresses = addresses;
    return out;
  }

  async create(dto: CustomerDto) {
    const c = await this.prisma.db.customer.create({ data: this.data(dto) as never });
    await this.prisma.db.consent.create({
      data: { customerId: c.id, type: 'ORDER_DATA', granted: true, source: 'PANEL', text: 'Registro presencial/telefónico autorizado por el titular para gestionar pedidos.' } as never,
    });
    await this.audit.log('customer.create', 'Customer', c.id, null, { name: c.name });
    return this.get(c.id);
  }

  async update(id: string, dto: UpdateCustomerDto) {
    const before = await this.get(id);
    await this.prisma.db.customer.update({ where: { id }, data: this.data(dto) });
    await this.audit.log('customer.update', 'Customer', id, { name: before.name, priceListId: before.priceListId }, { name: dto.name, priceListId: dto.priceListId });
    return this.get(id);
  }

  async remove(id: string) {
    await this.get(id);
    await this.prisma.db.customer.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log('customer.delete', 'Customer', id);
  }

  /** Registra un cambio de consentimiento (solo inserción: queda el historial completo). */
  async setConsent(id: string, dto: ConsentDto) {
    await this.get(id);
    const text =
      dto.type === 'MARKETING'
        ? dto.granted
          ? 'El titular aceptó recibir mensajes de marketing (registrado por el comercio).'
          : 'El titular revocó el consentimiento de marketing.'
        : dto.granted
          ? 'El titular autorizó el tratamiento de datos para pedidos.'
          : 'El titular revocó la autorización de tratamiento de datos.';
    const c = await this.prisma.db.consent.create({ data: { customerId: id, type: dto.type, granted: dto.granted, source: 'PANEL', text } as never });
    await this.audit.log('customer.consent', 'Customer', id, null, dto);
    return c;
  }

  /** Derecho de consulta (Ley 1581): exporta todos los datos del titular. */
  async exportData(id: string) {
    const c = await this.prisma.db.customer.findFirst({ where: { id } });
    if (!c) throw new NotFoundException('Cliente no encontrado');
    const [orders, consents, conversations] = await Promise.all([
      this.prisma.db.order.findMany({ where: { customerId: id }, include: { items: true } }),
      this.prisma.db.consent.findMany({ where: { customerId: id } }),
      this.prisma.db.conversation.findMany({ where: { customerId: id }, include: { messages: { select: { direction: true, content: true, createdAt: true } } } }),
    ]);
    await this.audit.log('customer.export', 'Customer', id);
    const { documentEnc, ...rest } = c;
    return {
      exportedAt: new Date().toISOString(),
      titular: { ...rest, document: this.crypto.decrypt(documentEnc) },
      orders,
      consents,
      conversations,
      note: 'Datos exportados por solicitud del titular (derecho de consulta, Ley 1581 de 2012).',
    };
  }

  /** Derecho de supresión: anonimiza el cliente y borra el contenido de sus conversaciones. */
  async anonymize(id: string) {
    const c = await this.get(id);
    const anonPhone = `anon-${this.crypto.sha256(`${id}:${c.phone}`).slice(0, 16)}`;
    await this.prisma.tx(async (tx) => {
      await tx.customer.update({
        where: { id },
        data: { name: 'Cliente anonimizado', phone: anonPhone, email: null, documentEnc: null, addresses: [], neighborhood: null, notes: null, tags: [], anonymizedAt: new Date() },
      });
      const convs = await tx.conversation.findMany({ where: { customerId: id }, select: { id: true } });
      await tx.conversation.updateMany({ where: { customerId: id }, data: { contactName: 'Anonimizado', contactPhone: null, botState: {}, referral: Prisma.DbNull } });
      await tx.message.updateMany({ where: { conversationId: { in: convs.map((x) => x.id) } }, data: { content: '[eliminado por solicitud del titular]', mediaKey: null, interactive: Prisma.DbNull } });
      await tx.order.updateMany({ where: { customerId: id }, data: { address: null, notes: null } });
      await tx.campaignRecipient.updateMany({ where: { customerId: id }, data: { phone: anonPhone, name: null } });
      await tx.waitlistEntry.deleteMany({ where: { phone: c.phone } });
    });
    await this.audit.log('customer.anonymize', 'Customer', id, { name: '[redactado]' }, { anonymized: true });
    return { ok: true };
  }

  /** Exportación Excel: celulares enmascarados salvo petición explícita del propietario (auditada). */
  async exportExcel(full: boolean) {
    const includeFull = full && ctx().role === 'OWNER';
    const rows = await this.prisma.db.customer.findMany({ where: { deletedAt: null, anonymizedAt: null }, orderBy: { name: 'asc' }, take: 50_000 });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Clientes');
    ws.addRow(['Nombre', 'Celular', 'Barrio', 'Etiquetas', 'Pedidos', 'Total comprado', 'Última compra']).font = { bold: true };
    const safe = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
    for (const r of rows) {
      ws.addRow([safe(r.name), includeFull ? r.phone : maskPhone(r.phone), safe(r.neighborhood ?? ''), r.tags.join(', '), r.ordersCount, r.totalSpent, r.lastOrderAt ?? '']);
    }
    await this.audit.log('customer.export_excel', 'Customer', null, null, { rows: rows.length, fullPhones: includeFull });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}

function maskDoc(doc: string | null) {
  if (!doc) return null;
  return doc.length <= 3 ? '***' : `${'*'.repeat(doc.length - 3)}${doc.slice(-3)}`;
}
