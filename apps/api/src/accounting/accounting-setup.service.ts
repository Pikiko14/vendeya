import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type AccountingAccount } from '@prisma/client';
import {
  ACCOUNTING_ACCOUNT_RENAMES,
  ACCOUNTING_DEFAULT_UPGRADES,
  ACCOUNTING_DEFAULTS_VERSION,
  ACCOUNTING_EVENT_KEYS,
  ACCOUNTING_EVENTS,
  ACCOUNTING_METHOD_KEYS,
  ACCOUNTING_METHODS,
  accountCreateSchema,
  accountingSettingsPatchSchema,
  accountingSetupSchema,
  accountLevel,
  accountUpdateSchema,
  costCenterSchema,
  costCenterUpdateSchema,
  DEFAULT_PAYMENT_ACCOUNTS,
  defaultRuleAccount,
  natureForCode,
  parentAccountCode,
  PUC_SEED,
  rulesPutSchema,
  thirdPartyDv,
  thirdPartySchema,
  thirdPartyUpdateSchema,
  type AccountingEvent,
  type AccountingMethod,
} from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { FiscalProfileService } from '../fiscal/fiscal-profile.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { SupplierDirectoryService } from '../suppliers/supplier-directory.service';
import { AccountingCoreService } from './accounting-core.service';
import { accountingConflict, bogotaDay, dayStart } from './accounting.util';

type Fee = { method: AccountingMethod; pct: number; fixed: number };

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** Configuración, asistente inicial, plan de cuentas, terceros, centros de costo y reglas. */
@Injectable()
export class AccountingSetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: AccountingCoreService,
    private readonly audit: AuditService,
    private readonly fiscal: FiscalProfileService,
    private readonly directory: SupplierDirectoryService,
  ) {}

  // ───────────── Configuración ─────────────

  async settingsRow() {
    return this.prisma.db.accountingSettings.findFirst();
  }

  async fees(): Promise<Fee[]> {
    const s = await this.settingsRow();
    return ((s?.fees ?? []) as Fee[]).filter((f) => f && f.method in ACCOUNTING_METHODS);
  }

  /** Cuenta donde entra el dinero de cada medio de pago (según las reglas de recaudo). */
  async paymentAccounts() {
    const rules = await this.prisma.db.accountingRule.findMany({ where: { event: 'RECEIPT', role: 'payment' } });
    const codes = [...new Set(Object.values(DEFAULT_PAYMENT_ACCOUNTS))];
    const defaults = await this.prisma.db.accountingAccount.findMany({ where: { code: { in: codes } }, select: { id: true, code: true } });
    const byCode = new Map(defaults.map((a) => [a.code, a.id]));
    return ACCOUNTING_METHOD_KEYS.map((method) => {
      const r = rules.find((x) => x.scope === `*|${method}`);
      return { method, accountId: r?.accountId ?? byCode.get(DEFAULT_PAYMENT_ACCOUNTS[method]) ?? null };
    });
  }

  /** Marco contable y tipo de negocio salen de los datos fiscales unificados (ya no de AccountingSettings). */
  async settingsView() {
    const [s, b] = await Promise.all([this.settingsRow(), this.fiscal.business()]);
    const me = ctx().userId ?? '';
    const prefs = (s?.userPrefs ?? {}) as Record<string, boolean>;
    return {
      configured: !!s?.configured,
      // Compatibilidad: se mantienen los valores por defecto; `configuredFramework`/`configuredBusinessType` dicen si de
      // verdad están guardados en los datos fiscales (null si no).
      framework: b.accountingFramework ?? 'MICRO',
      businessType: b.businessType ?? 'RETAIL',
      configuredFramework: b.accountingFramework ?? null,
      configuredBusinessType: b.businessType ?? null,
      /** Datos fiscales del negocio que faltan (se editan en Configuración → Datos fiscales). */
      fiscalMissing: await this.fiscal.missing('accounting'),
      startDate: s?.startDate ? bogotaDay(s.startDate) : null,
      accountantMode: typeof prefs[me] === 'boolean' ? prefs[me] : ctx().role === 'ACCOUNTANT',
      paymentAccounts: s?.configured ? await this.paymentAccounts() : [],
      fees: await this.fees(),
      cashShortageTreatment: (s?.cashShortageTreatment === 'EMPLOYEE' ? 'EMPLOYEE' : 'EXPENSE') as 'EXPENSE' | 'EMPLOYEE',
    };
  }

  /**
   * Actualiza una sola vez las cuentas y reglas por defecto de un comercio ya configurado cuando
   * cambian (ACCOUNTING_DEFAULTS_VERSION): crea las cuentas nuevas de la semilla, agrega las reglas de
   * papeles nuevos y mueve las reglas base que siguen en la cuenta por defecto anterior. Las reglas que
   * el contador cambió no se tocan. Los comprobantes ya contabilizados no cambian.
   */
  async upgradeDefaults(): Promise<{ upgraded: boolean; moved: string[] }> {
    const s = await this.settingsRow();
    if (!s?.configured || (s.defaultsVersion ?? 1) >= ACCOUNTING_DEFAULTS_VERSION) return { upgraded: false, moved: [] };
    const from = s.defaultsVersion ?? 1;
    const merchantId = requireMerchantId();
    const moved: string[] = [];
    await this.prisma.tx(
      async (tx) => {
        const claimed = await tx.accountingSettings.updateMany({ where: { merchantId, defaultsVersion: from }, data: { defaultsVersion: ACCOUNTING_DEFAULTS_VERSION } });
        if (claimed.count !== 1) return;
        await this.seedAccounts(tx);
        await this.seedRules(tx);
        const accounts = await tx.accountingAccount.findMany({ where: { postable: true }, select: { id: true, code: true } });
        const byCode = new Map(accounts.map((a) => [a.code, a.id]));
        for (const r of ACCOUNTING_ACCOUNT_RENAMES.filter((x) => x.version > from)) {
          const n = await tx.accountingAccount.updateMany({ where: { code: r.code, name: r.from }, data: { name: r.to } });
          if (n.count) moved.push(`${r.code}: «${r.from}» → «${r.to}»`);
        }
        for (const u of ACCOUNTING_DEFAULT_UPGRADES.filter((x) => x.version > from)) {
          const oldId = byCode.get(u.from);
          const newId = byCode.get(u.to);
          if (!oldId || !newId) continue;
          const r = await tx.accountingRule.updateMany({ where: { event: u.event, role: u.role, scope: '*|*', accountId: oldId }, data: { accountId: newId } });
          if (r.count) moved.push(`${u.event}.${u.role}: ${u.from} → ${u.to}`);
        }
      },
      { timeout: 60_000, maxWait: 20_000 },
    );
    await this.audit.log('accounting.defaults_upgrade', 'AccountingSettings', merchantId, { defaultsVersion: from }, { defaultsVersion: ACCOUNTING_DEFAULTS_VERSION, moved });
    return { upgraded: true, moved };
  }

  /** Siembra el PUC del comercio (idempotente: no toca cuentas existentes). */
  async seedAccounts(tx: Tx) {
    const merchantId = requireMerchantId();
    await tx.accountingAccount.createMany({
      data: PUC_SEED.map((a) => {
        const level = accountLevel(a.code)!;
        return {
          merchantId,
          code: a.code,
          name: a.name,
          friendlyName: a.friendlyName,
          level,
          nature: a.nature ?? natureForCode(a.code),
          parentCode: parentAccountCode(a.code),
          postable: level === 5,
          requiresThirdParty: !!a.requiresThirdParty,
          requiresCostCenter: !!a.requiresCostCenter,
        };
      }),
      skipDuplicates: true,
    });
  }

  /** Reglas base (evento → papel → cuenta por defecto) y una por medio de pago para el recaudo. */
  private async seedRules(tx: Tx) {
    const merchantId = requireMerchantId();
    const accounts = await tx.accountingAccount.findMany({ where: { postable: true }, select: { id: true, code: true } });
    const byCode = new Map(accounts.map((a) => [a.code, a.id]));
    const rows: Array<{ merchantId: string; event: string; role: string; scope: string; method: string | null; accountId: string }> = [];
    for (const event of ACCOUNTING_EVENT_KEYS) {
      for (const role of Object.keys(ACCOUNTING_EVENTS[event].roles)) {
        const id = byCode.get(defaultRuleAccount(event, role) ?? '');
        if (id) rows.push({ merchantId, event, role, scope: '*|*', method: null, accountId: id });
      }
    }
    for (const method of ACCOUNTING_METHOD_KEYS) {
      const id = byCode.get(DEFAULT_PAYMENT_ACCOUNTS[method]);
      if (id) rows.push({ merchantId, event: 'RECEIPT', role: 'payment', scope: `*|${method}`, method, accountId: id });
    }
    await tx.accountingRule.createMany({ data: rows, skipDuplicates: true });
  }

  /** Siguiente código auxiliar libre bajo una subcuenta (8 dígitos). */
  private async nextAuxCode(tx: Tx, parent: string) {
    const rows = await tx.accountingAccount.findMany({ where: { parentCode: parent }, select: { code: true } });
    const used = new Set(rows.map((r) => r.code));
    for (let i = 1; i <= 99; i++) {
      const code = `${parent}${String(i).padStart(2, '0')}`;
      if (!used.has(code)) return code;
    }
    throw new BadRequestException({ message: 'Esta subcuenta ya tiene 99 auxiliares', code: 'ACCOUNT_LIMIT' });
  }

  /** Auxiliar de banco/billetera: reutiliza la del mismo nombre o la semilla sin renombrar. */
  private async bankAccount(tx: Tx, name: string, kind: 'BANK' | 'WALLET') {
    const parent = kind === 'BANK' ? '111005' : '112005';
    const seedCode = kind === 'BANK' ? '11100501' : '11200501';
    const seedName = kind === 'BANK' ? 'Banco principal' : 'Billetera digital';
    const siblings = await tx.accountingAccount.findMany({ where: { parentCode: parent } });
    const same = siblings.find((a) => a.name.toLowerCase() === name.toLowerCase());
    if (same) return same;
    const seed = siblings.find((a) => a.code === seedCode && a.name === seedName);
    if (seed) return tx.accountingAccount.update({ where: { id: seed.id }, data: { name, friendlyName: name } });
    const code = await this.nextAuxCode(tx, parent);
    return tx.accountingAccount.create({
      data: { code, name, friendlyName: name, level: 5, nature: 'DEBIT', parentCode: parent, postable: true, custom: true } as never,
    });
  }

  private async setMethodRule(tx: Tx, method: AccountingMethod, accountId: string) {
    const merchantId = requireMerchantId();
    const scope = `*|${method}`;
    await tx.accountingRule.upsert({
      where: { merchantId_event_role_scope: { merchantId, event: 'RECEIPT', role: 'payment', scope } },
      create: { event: 'RECEIPT', role: 'payment', scope, method, accountId } as never,
      update: { accountId },
    });
  }

  /**
   * Asistente: siembra PUC, centros de costo por sede, auxiliares de bancos/billeteras, reglas por
   * defecto y terceros desde los clientes. Idempotente: repetirlo no duplica nada.
   */
  async setup(body: unknown) {
    const dto = accountingSetupSchema.parse(body);
    const merchantId = requireMerchantId();
    const before = await this.settingsView();
    await this.prisma.tx(
      async (tx) => {
        await this.seedAccounts(tx);
        await this.seedRules(tx);
        // Centros de costo: uno por sede.
        const locations = await tx.location.findMany({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true } });
        const existing = await tx.accountingCostCenter.findMany({ select: { locationId: true, code: true } });
        const codes = new Set(existing.map((c) => c.code));
        let n = existing.length;
        for (const l of locations) {
          if (existing.some((c) => c.locationId === l.id)) continue;
          let code: string;
          do code = `S${String(++n).padStart(2, '0')}`;
          while (codes.has(code));
          codes.add(code);
          await tx.accountingCostCenter.create({ data: { code, name: l.name.slice(0, 80), locationId: l.id } as never });
        }
        // Bancos y billeteras.
        const created: Array<{ name: string; kind: 'BANK' | 'WALLET'; account: AccountingAccount }> = [];
        for (const b of dto.banks) created.push({ ...b, account: await this.bankAccount(tx, b.name, b.kind) });
        const firstBank = created.find((b) => b.kind === 'BANK')?.account;
        const firstWallet = created.find((b) => b.kind === 'WALLET')?.account;
        const named = (word: string) => created.find((b) => b.name.toLowerCase().includes(word))?.account;
        const auto: Partial<Record<AccountingMethod, AccountingAccount | undefined>> = {
          CARD: firstBank,
          TRANSFER: firstBank,
          BRE_B: firstBank,
          ONLINE: firstBank,
          NEQUI: named('nequi') ?? firstWallet ?? firstBank,
          DAVIPLATA: named('daviplata') ?? firstWallet ?? firstBank,
        };
        for (const [method, acc] of Object.entries(auto)) if (acc) await this.setMethodRule(tx, method as AccountingMethod, acc.id);
        for (const m of dto.methods ?? []) {
          if (!m.bank) continue;
          const b = created.find((x) => x.name.toLowerCase() === m.bank!.toLowerCase());
          if (!b) throw new BadRequestException({ message: `El medio ${ACCOUNTING_METHODS[m.method]} apunta a "${m.bank}", que no está en tu lista de bancos y billeteras`, code: 'BANK_NOT_FOUND' });
          await this.setMethodRule(tx, m.method, b.account.id);
        }
        await this.core.genericThirdParty(tx);
        const data = { configured: true, startDate: dayStart(dto.startDate), defaultsVersion: ACCOUNTING_DEFAULTS_VERSION };
        await tx.accountingSettings.upsert({
          where: { merchantId },
          create: { ...data, configuredAt: new Date() } as never,
          update: { ...data, configuredAt: before.configured ? undefined : new Date() },
        });
      },
      { timeout: 60_000, maxWait: 20_000 },
    );
    // Marco contable y tipo de negocio: datos fiscales unificados (el asistente los reutiliza si ya están).
    await this.fiscal.patchBusiness({ accountingFramework: dto.framework, businessType: dto.businessType }, 'ACCOUNTING');
    const imported = await this.importThirdParties();
    await this.audit.log('accounting.setup', 'AccountingSettings', merchantId, before, { ...dto, importedThirdParties: imported });
    return { ...(await this.settingsView()), importedThirdParties: imported };
  }

  async patchSettings(body: unknown) {
    const dto = accountingSettingsPatchSchema.parse(body);
    if (!['OWNER', 'ADMIN', 'ACCOUNTANT'].includes(ctx().role ?? '') && Object.keys(dto).some((k) => k !== 'accountantMode')) {
      throw new ForbiddenException({ message: 'Tu rol es de solo lectura: solo puedes cambiar tu vista (Modo contador)', code: 'READ_ONLY' });
    }
    const merchantId = requireMerchantId();
    const before = await this.settingsView();
    await this.prisma.tx(async (tx) => {
      const row = await tx.accountingSettings.findFirst();
      const data: Record<string, unknown> = {};
      if (dto.startDate) data.startDate = dayStart(dto.startDate);
      if (dto.cashShortageTreatment) data.cashShortageTreatment = dto.cashShortageTreatment;
      if (dto.fees) {
        const byMethod = new Map(dto.fees.map((f) => [f.method, f]));
        data.fees = [...byMethod.values()].filter((f) => f.pct > 0 || f.fixed > 0);
      }
      if (dto.accountantMode !== undefined) data.userPrefs = { ...((row?.userPrefs ?? {}) as Record<string, boolean>), [ctx().userId!]: dto.accountantMode };
      if (dto.paymentAccounts?.length) {
        if (!row?.configured) await this.seedAccounts(tx);
        for (const p of dto.paymentAccounts) {
          const a = await tx.accountingAccount.findFirst({ where: { id: p.accountId } });
          if (!a || !a.postable || !a.active || !/^11/.test(a.code)) {
            throw new BadRequestException({ message: `Para ${ACCOUNTING_METHODS[p.method]} elige una cuenta auxiliar activa de caja, banco o billetera (11…)`, code: 'INVALID_PAYMENT_ACCOUNT' });
          }
          await this.setMethodRule(tx, p.method, a.id);
        }
      }
      await tx.accountingSettings.upsert({ where: { merchantId }, create: data as never, update: data });
    });
    if (dto.framework || dto.businessType) await this.fiscal.patchBusiness({ accountingFramework: dto.framework, businessType: dto.businessType }, 'ACCOUNTING');
    const after = await this.settingsView();
    // La preferencia de vista no es un cambio contable: no se audita sola.
    if (Object.keys(dto).some((k) => k !== 'accountantMode')) await this.audit.log('accounting.settings', 'AccountingSettings', merchantId, before, after);
    return after;
  }

  /**
   * Terceros desde los clientes con documento o datos fiscales (sin duplicar: único por tipo + número).
   * Se ejecuta en el asistente y en la contabilización retroactiva.
   */
  async importThirdParties() {
    let created = 0;
    let cursor: string | undefined;
    for (;;) {
      const batch = await this.prisma.db.customer.findMany({
        where: { deletedAt: null, anonymizedAt: null, ...(cursor ? { id: { gt: cursor } } : {}) },
        select: { id: true, documentEnc: true },
        orderBy: { id: 'asc' },
        take: 200,
      });
      if (!batch.length) break;
      cursor = batch[batch.length - 1]!.id;
      const fiscal = new Set((await this.prisma.db.customerFiscal.findMany({ where: { customerId: { in: batch.map((b) => b.id) } }, select: { customerId: true } })).map((f) => f.customerId));
      const linked = new Set((await this.prisma.db.accountingThirdParty.findMany({ where: { customerId: { in: batch.map((b) => b.id) } }, select: { customerId: true } })).map((t) => t.customerId));
      for (const c of batch) {
        if (linked.has(c.id) || (!c.documentEnc && !fiscal.has(c.id))) continue;
        await this.prisma.tx(async (tx) => {
          const party = await this.core.customerParty(tx, c.id);
          if (!party) return;
          await this.core.upsertThirdParty(tx, party, 'CUSTOMER', { customerId: c.id });
          created++;
        });
      }
    }
    return created;
  }

  async assertConfigured() {
    const s = await this.settingsRow();
    if (!s?.configured) accountingConflict('Primero configura la contabilidad: son 3 pasos y tarda menos de un minuto.', 'NOT_CONFIGURED');
    return s;
  }

  // ───────────── Plan de cuentas ─────────────

  async accounts(q: { q?: string; active?: string }) {
    const term = (q.q ?? '').trim().slice(0, 60);
    const rows = await this.prisma.db.accountingAccount.findMany({
      where: {
        ...(q.active === 'true' ? { active: true } : q.active === 'false' ? { active: false } : {}),
        ...(term ? { OR: [{ code: { startsWith: term } }, { name: { contains: term, mode: 'insensitive' } }, { friendlyName: { contains: term, mode: 'insensitive' } }] } : {}),
      },
      orderBy: { code: 'asc' },
    });
    const used = await this.prisma.db.accountingEntry.groupBy({ by: ['accountId'], where: { accountId: { in: rows.map((r) => r.id) } }, _count: { _all: true } });
    const has = new Set(used.map((u) => u.accountId));
    return rows.map((a) => this.accountView(a, has.has(a.id)));
  }

  accountView(a: AccountingAccount, hasMovements: boolean) {
    return {
      id: a.id,
      code: a.code,
      name: a.name,
      friendlyName: a.friendlyName ?? a.name,
      level: a.level,
      nature: a.nature,
      parentCode: a.parentCode,
      postable: a.postable,
      active: a.active,
      requiresThirdParty: a.requiresThirdParty,
      requiresCostCenter: a.requiresCostCenter,
      custom: a.custom,
      hasMovements,
    };
  }

  async createAccount(body: unknown) {
    await this.assertConfigured();
    const dto = accountCreateSchema.parse(body);
    const parent = await this.prisma.db.accountingAccount.findFirst({ where: { code: dto.parentCode } });
    if (!parent || parent.level !== 4) throw new BadRequestException({ message: 'Las auxiliares se crean bajo una subcuenta (6 dígitos) existente', code: 'INVALID_PARENT' });
    if (dto.code && !dto.code.startsWith(dto.parentCode)) throw new BadRequestException({ message: `El código debe empezar por ${dto.parentCode}`, code: 'INVALID_CODE' });
    try {
      const a = await this.prisma.tx(async (tx) => {
        const code = dto.code ?? (await this.nextAuxCode(tx, parent.code));
        return tx.accountingAccount.create({
          data: {
            code,
            name: dto.name,
            friendlyName: dto.name,
            level: 5,
            nature: parent.nature,
            parentCode: parent.code,
            postable: true,
            custom: true,
            requiresThirdParty: dto.requiresThirdParty ?? false,
            requiresCostCenter: dto.requiresCostCenter ?? false,
          } as never,
        });
      });
      await this.audit.log('accounting.account.create', 'AccountingAccount', a.id, null, { code: a.code, name: a.name });
      return this.accountView(a, false);
    } catch (e) {
      if (isUnique(e)) accountingConflict('Ya existe una cuenta con ese código', 'ACCOUNT_EXISTS');
      throw e;
    }
  }

  async updateAccount(id: string, body: unknown) {
    const dto = accountUpdateSchema.parse(body);
    const a = await this.prisma.db.accountingAccount.findFirst({ where: { id } });
    if (!a) throw new NotFoundException({ message: 'Cuenta no encontrada', code: 'ACCOUNT_NOT_FOUND' });
    const data: Record<string, unknown> = { ...dto };
    if (dto.name) data.friendlyName = a.custom || !a.friendlyName ? dto.name : a.friendlyName;
    const updated = await this.prisma.db.accountingAccount.update({ where: { id }, data });
    await this.audit.log('accounting.account.update', 'AccountingAccount', id, { name: a.name, active: a.active, requiresThirdParty: a.requiresThirdParty, requiresCostCenter: a.requiresCostCenter }, dto);
    const used = await this.prisma.db.accountingEntry.count({ where: { accountId: id } });
    return this.accountView(updated, used > 0);
  }

  async deleteAccount(id: string) {
    const a = await this.prisma.db.accountingAccount.findFirst({ where: { id } });
    if (!a) throw new NotFoundException({ message: 'Cuenta no encontrada', code: 'ACCOUNT_NOT_FOUND' });
    if (!a.custom) accountingConflict('Las cuentas del PUC no se borran: puedes desactivarla.', 'ACCOUNT_SEED');
    if (await this.prisma.db.accountingEntry.count({ where: { accountId: id } })) accountingConflict('Esta cuenta tiene movimientos: desactívala en lugar de borrarla.', 'ACCOUNT_HAS_MOVEMENTS');
    if (await this.prisma.db.accountingRule.count({ where: { accountId: id } })) accountingConflict('Una regla de contabilización usa esta cuenta: cámbiala primero.', 'ACCOUNT_IN_RULE');
    await this.prisma.db.accountingAccount.delete({ where: { id } });
    await this.audit.log('accounting.account.delete', 'AccountingAccount', id, { code: a.code, name: a.name }, null);
    return { ok: true };
  }

  // ───────────── Terceros ─────────────

  thirdPartyView(t: { id: string; docType: string; docNumber: string; dv: number | null; personType: string; name: string; tradeName: string | null; roles: string[]; regime: string | null; responsibilities: string[]; cityCode: string | null; email: string | null; phone: string | null; address: string | null; customerId: string | null; supplierId: string | null; active: boolean }) {
    return { ...t, displayDocument: t.dv !== null ? `${t.docNumber}-${t.dv}` : t.docNumber };
  }

  async thirdParties(q: { q?: string; role?: string; active?: string }) {
    // Proveedores: una sola lista con Inventario → Proveedores.
    if (!q.role || q.role === 'SUPPLIER') await this.directory.sync();
    const term = (q.q ?? '').trim().slice(0, 60);
    const digits = term.replace(/\D/g, '');
    const rows = await this.prisma.db.accountingThirdParty.findMany({
      where: {
        ...(q.active === 'false' ? { active: false } : q.active === 'all' ? {} : { active: true }),
        ...(q.role ? { roles: { has: q.role } } : {}),
        ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { tradeName: { contains: term, mode: 'insensitive' } }, ...(digits.length >= 3 ? [{ docNumber: { startsWith: digits } }] : [{ docNumber: { startsWith: term.toUpperCase() } }])] } : {}),
      },
      orderBy: { name: 'asc' },
      take: 100,
    });
    return rows.map((t) => this.thirdPartyView(t));
  }

  async createThirdParty(body: unknown) {
    const dto = thirdPartySchema.parse(body);
    const docNumber = dto.docType === 'NIT' ? dto.docNumber.replace(/\D/g, '') : dto.docNumber.toUpperCase();
    try {
      const t = await this.prisma.db.accountingThirdParty.create({ data: { ...dto, docNumber, dv: thirdPartyDv(dto.docType, docNumber) } as never });
      await this.audit.log('accounting.third_party.create', 'AccountingThirdParty', t.id, null, { docType: t.docType, roles: t.roles });
      if (t.roles.includes('SUPPLIER')) await this.directory.fromThirdParty(t.id);
      return this.thirdPartyView(t);
    } catch (e) {
      if (isUnique(e)) {
        // Se devuelve el tercero existente para que el panel ofrezca usarlo («Ya tienes este proveedor»).
        const t = await this.prisma.db.accountingThirdParty.findFirst({ where: { docType: dto.docType, docNumber }, select: { id: true, name: true, roles: true, active: true, docNumber: true, dv: true } });
        accountingConflict(t ? `Ya tienes a ${t.name} con ese documento.` : 'Ya existe un tercero con ese tipo y número de documento', 'THIRD_PARTY_EXISTS', t ? { thirdPartyId: t.id, name: t.name, roles: t.roles, active: t.active, displayDocument: t.dv !== null ? `${t.docNumber}-${t.dv}` : t.docNumber } : undefined);
      }
      throw e;
    }
  }

  async updateThirdParty(id: string, body: unknown) {
    const dto = thirdPartyUpdateSchema.parse(body);
    const t = await this.prisma.db.accountingThirdParty.findFirst({ where: { id } });
    if (!t) throw new NotFoundException({ message: 'Tercero no encontrado', code: 'THIRD_PARTY_NOT_FOUND' });
    const updated = await this.prisma.db.accountingThirdParty.update({ where: { id }, data: dto as never });
    await this.audit.log('accounting.third_party.update', 'AccountingThirdParty', id, null, { fields: Object.keys(dto) });
    if (updated.roles.includes('SUPPLIER') || updated.supplierId) await this.directory.fromThirdParty(id);
    return this.thirdPartyView(updated);
  }

  // ───────────── Centros de costo ─────────────

  costCenters() {
    return this.prisma.db.accountingCostCenter.findMany({ orderBy: { code: 'asc' } });
  }

  async createCostCenter(body: unknown) {
    const dto = costCenterSchema.parse(body);
    if (dto.locationId && !(await this.prisma.db.location.findFirst({ where: { id: dto.locationId, deletedAt: null } }))) throw new BadRequestException({ message: 'Sede no encontrada', code: 'LOCATION_NOT_FOUND' });
    try {
      const c = await this.prisma.db.accountingCostCenter.create({ data: { ...dto, code: dto.code.toUpperCase() } as never });
      await this.audit.log('accounting.cost_center.create', 'AccountingCostCenter', c.id, null, dto);
      return c;
    } catch (e) {
      if (isUnique(e)) accountingConflict('Ya existe un centro de costo con ese código', 'COST_CENTER_EXISTS');
      throw e;
    }
  }

  async updateCostCenter(id: string, body: unknown) {
    const dto = costCenterUpdateSchema.parse(body);
    const c = await this.prisma.db.accountingCostCenter.findFirst({ where: { id } });
    if (!c) throw new NotFoundException({ message: 'Centro de costo no encontrado', code: 'COST_CENTER_NOT_FOUND' });
    const updated = await this.prisma.db.accountingCostCenter.update({ where: { id }, data: dto });
    await this.audit.log('accounting.cost_center.update', 'AccountingCostCenter', id, { name: c.name, active: c.active }, dto);
    return updated;
  }

  // ───────────── Reglas ─────────────

  async rules() {
    const [rules, accounts, categories] = await Promise.all([
      this.prisma.db.accountingRule.findMany(),
      this.prisma.db.accountingAccount.findMany({ where: { postable: true }, select: { id: true, code: true, name: true, friendlyName: true, active: true } }),
      this.prisma.db.category.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
    ]);
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const byCode = new Map(accounts.map((a) => [a.code, a]));
    const catName = new Map(categories.map((c) => [c.id, c.name]));
    const acc = (a?: { id: string; code: string; name: string; friendlyName: string | null; active: boolean }) =>
      a ? { accountId: a.id, code: a.code, name: a.name, friendlyName: a.friendlyName ?? a.name, accountActive: a.active } : { accountId: null, code: null, name: null, friendlyName: null, accountActive: false };
    const events = ACCOUNTING_EVENT_KEYS.map((event) => {
      const ev = ACCOUNTING_EVENTS[event];
      return {
        event,
        label: ev.label,
        friendly: ev.friendly,
        help: ev.help,
        roles: Object.entries(ev.roles).map(([role, def]) => {
          const base = rules.find((r) => r.event === event && r.role === role && r.scope === '*|*');
          const d = def as { label: string; help: string; default: string; byCategory?: boolean; byMethod?: boolean };
          return { role, label: d.label, help: d.help, byCategory: !!d.byCategory, byMethod: !!d.byMethod, ...acc(base ? byId.get(base.accountId) : byCode.get(d.default)) };
        }),
      };
    });
    const overrides = rules
      .filter((r) => r.scope !== '*|*')
      .map((r) => ({ id: r.id, event: r.event, role: r.role, categoryId: r.categoryId, categoryName: r.categoryId ? (catName.get(r.categoryId) ?? null) : null, method: r.method, ...acc(byId.get(r.accountId)) }));
    return { events, overrides };
  }

  async putRules(body: unknown) {
    await this.assertConfigured();
    const dto = rulesPutSchema.parse(body);
    const before = await this.rules();
    await this.prisma.tx(async (tx) => {
      for (const r of dto.rules) {
        const roles = ACCOUNTING_EVENTS[r.event as AccountingEvent].roles as Record<string, unknown>;
        if (!(r.role in roles)) throw new BadRequestException({ message: `El evento ${ACCOUNTING_EVENTS[r.event].label} no tiene el papel "${r.role}"`, code: 'INVALID_RULE' });
        const scope = `${r.categoryId ?? '*'}|${r.method ?? '*'}`;
        const key = { merchantId_event_role_scope: { merchantId: requireMerchantId(), event: r.event, role: r.role, scope } };
        if (r.accountId === null) {
          if (scope === '*|*') throw new BadRequestException({ message: 'La regla base no se elimina: cámbiale la cuenta', code: 'INVALID_RULE' });
          await tx.accountingRule.deleteMany({ where: { event: r.event, role: r.role, scope } });
          continue;
        }
        const a = await tx.accountingAccount.findFirst({ where: { id: r.accountId } });
        if (!a || !a.postable || !a.active) throw new BadRequestException({ message: 'Elige una cuenta auxiliar activa (8 dígitos)', code: 'INVALID_RULE_ACCOUNT' });
        if (r.categoryId && !(await tx.category.findFirst({ where: { id: r.categoryId, deletedAt: null } }))) throw new BadRequestException({ message: 'Categoría no encontrada', code: 'CATEGORY_NOT_FOUND' });
        await tx.accountingRule.upsert({ where: key, create: { event: r.event, role: r.role, scope, categoryId: r.categoryId ?? null, method: r.method ?? null, accountId: a.id } as never, update: { accountId: a.id } });
      }
    });
    const after = await this.rules();
    await this.audit.log('accounting.rules', 'AccountingRule', null, { changes: dto.rules.length, before: before.overrides.length }, { rules: dto.rules });
    return after;
  }
}
