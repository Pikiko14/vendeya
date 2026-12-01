/* eslint-disable no-console */
import { Prisma, type PrismaClient } from '@prisma/client';
import { computeInvoice, computePosTotals, countCash, POS_PAYMENT_KEYS, settlePayments, TAX_CODES, taxCodeFromRate, type PosPaymentInput, type TaxCode } from '@vendeya/shared';
import * as argon2 from 'argon2';
import { randomBytes, randomUUID } from 'node:crypto';
import { computeDocumentKey, qrString, type PartySnapshot, type UblDocument } from '../src/einvoicing/ubl';

const DEMO_PASSWORD = 'VendeYa-Demo-2026';
const SOFTWARE = { providerNit: '900373115', softwareId: 'a1b2c3d4-sim-vendeya-0001', softwarePin: '12345', technicalKey: null };
const SLUGS = ['moda-andina', 'el-surtidor'];
const CASHIER = { email: 'cajero.moda@vendeya.demo', name: 'Camilo Cajero' };
/** PIN de supervisor demo de los dueños (solo SEED_DEMO). */
const DEMO_PIN = '2468';

/**
 * Punto de venta demo (idempotente): una caja por sede de Moda Andina y El Surtidor, resolución POS,
 * PIN de supervisor de los dueños, cajero de Moda Andina en la sede principal y un turno cerrado con
 * ventas (documentos equivalentes POS aceptados) para ver el informe Z y los reportes.
 */
export async function seedPos(sys: PrismaClient) {
  const passwordHash = await argon2.hash(DEMO_PASSWORD, { type: argon2.argon2id });
  for (const slug of SLUGS) {
    const m = await sys.merchant.findUnique({ where: { slug } });
    if (!m) continue;
    if (await sys.cashRegister.findFirst({ where: { merchantId: m.id } })) {
      console.log(`· POS de ${m.name} ya existe`);
      continue;
    }
    const locations = await sys.location.findMany({ where: { merchantId: m.id, deletedAt: null }, orderBy: { createdAt: 'asc' } });
    if (!locations.length) continue;
    const registers = [];
    for (const [i, l] of locations.entries()) {
      registers.push(await sys.cashRegister.create({ data: { merchantId: m.id, locationId: l.id, name: i === 0 ? 'Caja principal' : `Caja ${l.name}` } }));
    }
    if (!(await sys.numberingResolution.findFirst({ where: { merchantId: m.id, documentType: 'POS', active: true } }))) {
      await sys.numberingResolution.create({
        data: { merchantId: m.id, documentType: 'POS', resolutionNumber: '18764000008888', prefix: 'POS', rangeFrom: 1, rangeTo: 1_000_000, nextNumber: 1, validFrom: new Date('2026-01-01T00:00:00Z'), validTo: new Date('2030-12-31T00:00:00Z'), active: true },
      });
    }
    const owner = await sys.membership.findFirst({ where: { merchantId: m.id, role: 'OWNER' } });
    if (owner && !(await sys.posSupervisorPin.findFirst({ where: { merchantId: m.id, userId: owner.userId } }))) {
      await sys.posSupervisorPin.create({ data: { merchantId: m.id, userId: owner.userId, pinHash: await argon2.hash(DEMO_PIN, { type: argon2.argon2id }) } });
    }
    console.log(`✔ POS de ${m.name}: ${registers.length} caja(s) y resolución POS`);
    if (slug !== 'moda-andina') continue;

    const user = await sys.user.upsert({ where: { email: CASHIER.email }, create: { email: CASHIER.email, name: CASHIER.name, passwordHash, emailVerifiedAt: new Date() }, update: {} });
    await sys.membership.upsert({
      where: { userId_merchantId: { userId: user.id, merchantId: m.id } },
      create: { userId: user.id, merchantId: m.id, role: 'CASHIER', allLocations: false, locationIds: [locations[0]!.id] },
      update: { role: 'CASHIER', allLocations: false, locationIds: [locations[0]!.id], active: true },
    });
    await seedClosedSession(sys, m.id, registers[0]!, user.id);
    console.log(`✔ Cajero ${CASHIER.email} y un turno cerrado con ventas en ${m.name}`);
  }
}

async function seedClosedSession(sys: PrismaClient, merchantId: string, register: { id: string; locationId: string }, userId: string) {
  const loc = register.locationId;
  const variants = await sys.variant.findMany({
    where: { merchantId, deletedAt: null, active: true, stockLevels: { some: { locationId: loc, onHand: { gte: 5 } } } },
    select: { id: true, sku: true, title: true, price: true, product: { select: { name: true, taxCode: true, taxRate: true } }, stockLevels: { where: { locationId: loc }, select: { onHand: true, reserved: true, avgCost: true } } },
    take: 3,
  });
  if (variants.length < 2) return;
  const profile = await sys.fiscalProfile.findUnique({ where: { merchantId } });
  const resolution = await sys.numberingResolution.findFirstOrThrow({ where: { merchantId, documentType: 'POS', active: true } });
  const opened = new Date(Date.now() - 26 * 3600_000);
  const closed = new Date(opened.getTime() + 9 * 3600_000);
  const session = await sys.cashSession.create({
    data: { merchantId, clientId: randomUUID(), registerId: register.id, locationId: loc, userId, deviceId: 'demo-caja-principal', openingFloat: 150_000, openedAt: opened },
  });
  const plans: Array<{ lines: Array<{ v: (typeof variants)[number]; qty: number }>; payments: (total: number) => PosPaymentInput[] }> = [
    { lines: [{ v: variants[0]!, qty: 1 }], payments: (t) => [{ method: 'CASH', amount: t, received: Math.ceil(t / 50_000) * 50_000 }] },
    { lines: [{ v: variants[1]!, qty: 2 }], payments: (t) => [{ method: 'CASH', amount: Math.floor(t / 2), received: Math.floor(t / 2) }, { method: 'CARD', amount: t - Math.floor(t / 2), reference: 'VOUCHER-0001' }] },
    { lines: [{ v: variants[variants.length - 1]!, qty: 1 }], payments: (t) => [{ method: 'NEQUI', amount: t, reference: 'NQ-DEMO-1' }] },
  ];
  const seller = (profile?.party ?? null) as PartySnapshot | null;
  const counter = await sys.merchantCounter.upsert({ where: { merchantId }, create: { merchantId, orderSeq: 0 }, update: {} });
  let seq = counter.orderSeq;
  let docNumber = resolution.nextNumber;
  const byMethodTotal = Object.fromEntries(POS_PAYMENT_KEYS.map((k) => [k, 0])) as Record<string, number>;
  for (const [i, plan] of plans.entries()) {
    const at = new Date(opened.getTime() + (i + 1) * 2 * 3600_000);
    const totals = computePosTotals(plan.lines.map((l) => ({ unitPrice: l.v.price, quantity: l.qty })));
    const payments = plan.payments(totals.total);
    const settle = settlePayments(totals.total, payments);
    for (const k of POS_PAYMENT_KEYS) byMethodTotal[k] += settle.byMethod[k];
    const taxCodeOf = (v: (typeof variants)[number]) => (v.product.taxCode in TAX_CODES ? v.product.taxCode : taxCodeFromRate(v.product.taxRate)) as TaxCode;
    const lineInputs = plan.lines.map((l) => ({ description: `${l.v.product.name}${l.v.title !== 'Única' ? ` - ${l.v.title}` : ''}`, quantity: l.qty, unitPriceGross: l.v.price * 100, taxCode: taxCodeOf(l.v), sku: l.v.sku }));
    const calc = computeInvoice(lineInputs);
    const order = await sys.order.create({
      data: {
        merchantId,
        number: ++seq,
        publicToken: randomBytes(18).toString('base64url'),
        channel: 'COUNTER',
        status: 'DELIVERED',
        locationId: loc,
        sellerId: userId,
        deliveryType: 'PICKUP',
        subtotal: totals.subtotal,
        taxTotal: Math.round(calc.taxTotal / 100),
        total: totals.total,
        paidTotal: totals.total,
        paymentMethod: payments[0]!.method,
        paymentStatus: 'PAID',
        notes: `Venta POS C1-${String(i + 1).padStart(6, '0')} (demo)`,
        confirmedAt: at,
        createdAt: at,
        items: {
          create: plan.lines.map((l, j) => ({
            merchantId,
            variantId: l.v.id,
            productName: l.v.product.name,
            variantTitle: l.v.title,
            quantity: l.qty,
            baseQuantity: l.qty,
            unitPrice: l.v.price,
            taxRate: TAX_CODES[taxCodeOf(l.v)].rate,
            total: totals.lineTotals[j]!,
            costAtSale: new Prisma.Decimal((Number(l.v.stockLevels[0]?.avgCost ?? 0) * l.qty).toFixed(2)),
          })),
        },
        history: { create: [{ merchantId, toStatus: 'DELIVERED', userId, note: 'Venta POS (demo)' }] },
        payments: { create: payments.map((p) => ({ merchantId, method: p.method, amount: p.amount, status: 'CONFIRMED', reference: p.reference ?? null, confirmedById: userId, confirmedAt: at })) },
      },
    });
    for (const l of plan.lines) {
      const lvl = await sys.stockLevel.update({ where: { variantId_locationId: { variantId: l.v.id, locationId: loc } }, data: { onHand: { decrement: l.qty }, version: { increment: 1 } } });
      await sys.inventoryMovement.create({ data: { merchantId, variantId: l.v.id, locationId: loc, type: 'SALE', quantity: -l.qty, balanceAfter: lvl.onHand, unitCost: lvl.avgCost, referenceType: 'Order', referenceId: order.id, userId, note: 'Venta POS (demo)', createdAt: at } });
    }
    let documentId: string | null = null;
    if (seller) {
      const number = docNumber++;
      const customer: PartySnapshot = { personType: 'NATURAL', idType: 'CC', idNumber: '222222222222', name: 'Consumidor final', responsibilities: ['R-99-PN'], email: '', finalConsumer: true };
      const doc: UblDocument = {
        id: randomUUID(),
        type: 'POS',
        environment: 'HABILITACION',
        prefix: resolution.prefix,
        number,
        fullNumber: `${resolution.prefix}${number}`,
        issueDate: at,
        dueDate: null,
        customer,
        seller,
        lines: calc.lines,
        taxSubtotals: calc.taxSubtotals,
        withholdings: [],
        lineExtension: calc.lineExtension,
        taxExclusive: calc.taxExclusive,
        taxTotal: calc.taxTotal,
        ivaTotal: calc.ivaTotal,
        incTotal: calc.incTotal,
        payable: calc.payable,
        paymentMeans: settle.byMethod.CARD > settle.byMethod.CASH ? 'CARD' : settle.byMethod.NEQUI ? 'TRANSFER' : 'CASH',
        notes: null,
        orderIds: [order.id],
        resolution: { resolutionNumber: resolution.resolutionNumber, prefix: resolution.prefix, rangeFrom: resolution.rangeFrom, rangeTo: resolution.rangeTo, validFrom: '2026-01-01', validTo: '2030-12-31', internal: false },
        reasonCode: null,
        reasonDescription: null,
        related: null,
      };
      const key = computeDocumentKey(doc, SOFTWARE);
      const retain = new Date(at);
      retain.setUTCFullYear(retain.getUTCFullYear() + (profile?.retentionYears ?? 10));
      await sys.electronicDocument.create({
        data: {
          id: doc.id,
          merchantId,
          type: 'POS',
          status: 'ACCEPTED',
          environment: 'HABILITACION',
          prefix: doc.prefix,
          number,
          fullNumber: doc.fullNumber,
          resolutionId: resolution.id,
          resolution: doc.resolution as never,
          issueDate: at,
          customer: customer as never,
          seller: seller as never,
          lines: calc.lines as never,
          taxSubtotals: calc.taxSubtotals as never,
          withholdings: [] as never,
          lineExtension: BigInt(calc.lineExtension),
          taxExclusive: BigInt(calc.taxExclusive),
          taxTotal: BigInt(calc.taxTotal),
          ivaTotal: BigInt(calc.ivaTotal),
          incTotal: BigInt(calc.incTotal),
          payable: BigInt(calc.payable),
          paymentMeans: doc.paymentMeans,
          orderIds: [order.id],
          cufe: key,
          qrData: qrString(doc, key),
          providerName: 'Proveedor simulado VendeYa',
          providerTrackingId: `SIM-${randomUUID()}`,
          retainUntil: retain,
          idempotencyKey: `seed-pos:${doc.id}`,
          attempts: 1,
          createdAt: at,
          sentAt: at,
          acceptedAt: at,
        },
      });
      for (const [from, to, message] of [[null, 'QUEUED', `${doc.fullNumber} emitido desde el punto de venta (demo)`], ['QUEUED', 'SENT', 'Enviado a Proveedor simulado VendeYa'], ['SENT', 'ACCEPTED', 'Documento validado por la DIAN']] as const) {
        await sys.electronicDocumentEvent.create({ data: { merchantId, documentId: doc.id, fromStatus: from, toStatus: to, source: 'SYSTEM', message, createdAt: at } });
      }
      documentId = doc.id;
    }
    await sys.posSale.create({
      data: {
        merchantId,
        clientId: randomUUID(),
        sessionId: session.id,
        registerId: register.id,
        locationId: loc,
        userId,
        orderId: order.id,
        documentId,
        documentType: documentId ? 'POS' : 'NONE',
        provisionalNumber: `C1-${String(i + 1).padStart(6, '0')}`,
        clientCreatedAt: at,
        createdAt: at,
        subtotal: totals.subtotal,
        total: totals.total,
        taxTotal: Math.round(calc.taxTotal / 100),
        payments: payments as never,
        byMethod: settle.byMethod as never,
        cashIn: settle.cashIn,
        change: settle.change,
        lines: plan.lines.map((l, j) => ({
          variantId: l.v.id,
          productId: '',
          name: l.v.product.name,
          variantTitle: l.v.title,
          sku: l.v.sku,
          saleUnitId: null,
          saleUnitName: 'Unidad',
          factor: 1,
          quantity: l.qty,
          baseQuantity: l.qty,
          unitPrice: l.v.price,
          discount: 0,
          globalDiscount: 0,
          total: totals.lineTotals[j]!,
          taxCode: taxCodeOf(l.v),
          taxRate: TAX_CODES[taxCodeOf(l.v)].rate,
        })) as never,
      },
    });
  }
  await sys.merchantCounter.update({ where: { merchantId }, data: { orderSeq: seq } });
  await sys.numberingResolution.update({ where: { id: resolution.id }, data: { nextNumber: docNumber } });
  const withdrawal = 100_000;
  await sys.cashMovement.create({ data: { merchantId, clientId: randomUUID(), sessionId: session.id, type: 'WITHDRAWAL', amount: withdrawal, reason: 'Retiro a caja fuerte (demo)', userId, createdAt: new Date(opened.getTime() + 7 * 3600_000) } });
  // Arqueo: faltan 500 pesos en efectivo.
  const cashExpected = 150_000 + byMethodTotal.CASH! - withdrawal;
  const target = cashExpected - 500;
  const counted = { bills: {} as Record<string, number>, coins: {} as Record<string, number> };
  let rest = target;
  for (const d of [100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000]) if (rest >= d) { counted.bills[String(d)] = Math.floor(rest / d); rest %= d; }
  for (const d of [500, 200, 100, 50]) if (rest >= d) { counted.coins[String(d)] = Math.floor(rest / d); rest %= d; }
  const cashCounted = countCash(counted);
  const expectedByMethod: Record<string, number> = { ...byMethodTotal, CASH: cashExpected };
  const countedByMethod: Record<string, number> = { ...byMethodTotal, CASH: cashCounted };
  const differenceByMethod = Object.fromEntries(POS_PAYMENT_KEYS.map((k) => [k, countedByMethod[k]! - expectedByMethod[k]!]));
  await sys.cashSession.update({
    where: { id: session.id },
    data: {
      status: 'CLOSED',
      closedAt: closed,
      serverClosedAt: closed,
      closedById: userId,
      countedDenominations: counted,
      countedOther: { CARD: byMethodTotal.CARD! },
      expectedByMethod,
      countedByMethod,
      differenceByMethod,
      cashExpected,
      cashCounted,
      cashDifference: cashCounted - cashExpected,
      notes: 'Turno demo',
    },
  });
}
