import { SupplierDirectoryService } from './supplier-directory.service';

jest.mock('../common/context', () => ({ ...jest.requireActual('../common/context'), requireMerchantId: () => 'm1' }));

type Row = Record<string, any>;
let seq = 0;
const match = (r: Row, w: Row = {}): boolean =>
  Object.entries(w).every(([k, v]) => {
    if (v && typeof v === 'object' && 'not' in v) return r[k] !== v.not;
    if (v && typeof v === 'object' && 'has' in v) return (r[k] ?? []).includes(v.has);
    if (v && typeof v === 'object' && 'in' in v) return v.in.includes(r[k]);
    return r[k] === v;
  });
function table(rows: Row[]) {
  return {
    rows,
    findMany: async ({ where }: { where?: Row } = {}) => rows.filter((r) => match(r, where)),
    findFirst: async ({ where }: { where?: Row } = {}) => rows.find((r) => match(r, where)) ?? null,
    create: async ({ data }: { data: Row }) => (rows.push({ id: `n${++seq}`, roles: [], active: true, deletedAt: null, createdAt: new Date(), ...data }), rows.at(-1)),
    update: async ({ where, data }: { where: Row; data: Row }) => Object.assign(rows.find((r) => r.id === where.id)!, data),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => ({ count: rows.filter((r) => match(r, where)).map((r) => Object.assign(r, data)).length }),
  };
}

function setup(suppliers: Row[], thirdParties: Row[]) {
  const supplier = table(suppliers);
  const accountingThirdParty = table(thirdParties);
  const db = { supplier, accountingThirdParty, $executeRaw: async () => 0 };
  const prisma = { db, tx: async (fn: (tx: unknown) => unknown) => fn(db) };
  const svc = new SupplierDirectoryService(prisma as never, { log: jest.fn() } as never);
  return { svc, supplier, accountingThirdParty };
}

describe('una sola lista de proveedores', () => {
  it('une por NIT, crea lo que falta en cada lado y no duplica al repetir', async () => {
    const { svc, supplier, accountingThirdParty } = setup(
      [
        { id: 's1', name: 'Distribuidora Andina', nit: '900.123.456-7', deletedAt: null, createdAt: new Date(1) }, // ya existe en Compras
        { id: 's2', name: 'Tecno Mayorista', nit: '800555444', deletedAt: null, createdAt: new Date(2) }, // solo en Inventario
        { id: 's3', name: 'Don Pepe', nit: null, deletedAt: null, createdAt: new Date(3) }, // sin NIT
      ],
      [
        { id: 't1', docType: 'NIT', docNumber: '900123456', dv: 7, name: 'Distribuidora Andina SAS', roles: ['SUPPLIER'], supplierId: null, active: true, createdAt: new Date(1) },
        { id: 't2', docType: 'CC', docNumber: '1020304050', dv: null, name: 'Luisa Gómez', roles: ['SUPPLIER'], supplierId: null, active: true, phone: '3001112233', createdAt: new Date(2) }, // solo en Compras
        { id: 't3', docType: 'NIT', docNumber: '811000111', dv: 2, name: 'Cliente SAS', roles: ['CUSTOMER'], supplierId: null, active: true, createdAt: new Date(3) }, // no es proveedor
      ],
    );
    const r1 = await svc.sync();
    expect(accountingThirdParty.rows.find((t) => t.id === 't1')!.supplierId).toBe('s1');
    const t2Supplier = accountingThirdParty.rows.find((t) => t.docNumber === '800555444')!;
    expect(t2Supplier).toMatchObject({ supplierId: 's2', roles: ['SUPPLIER'], name: 'Tecno Mayorista' });
    const luisa = supplier.rows.find((s) => s.name === 'Luisa Gómez')!;
    expect(luisa).toMatchObject({ nit: null, phone: '3001112233' });
    expect(accountingThirdParty.rows.find((t) => t.id === 't2')!.supplierId).toBe(luisa.id);
    expect(accountingThirdParty.rows.find((t) => t.id === 't3')!.supplierId).toBeNull();
    expect(supplier.rows.find((s) => s.id === 's3')).toBeTruthy(); // sin NIT: se queda en Inventario (falta NIT)
    expect(r1).toEqual({ linked: 1, created: 2 });

    const before = { s: supplier.rows.length, t: accountingThirdParty.rows.length };
    expect(await svc.sync()).toEqual({ linked: 0, created: 0 });
    expect({ s: supplier.rows.length, t: accountingThirdParty.rows.length }).toEqual(before);
  });

  it('editar en Compras actualiza el proveedor de Inventario (nombre, contacto, NIT y estado)', async () => {
    const { svc, supplier } = setup(
      [{ id: 's1', name: 'Viejo nombre', nit: '900123456', deletedAt: null, createdAt: new Date() }],
      [{ id: 't1', docType: 'NIT', docNumber: '900123456', dv: 7, name: 'Nuevo Nombre SAS', tradeName: null, roles: ['SUPPLIER'], supplierId: 's1', active: false, email: 'a@b.co', phone: null, createdAt: new Date() }],
    );
    await svc.fromThirdParty('t1');
    expect(supplier.rows[0]).toMatchObject({ name: 'Nuevo Nombre SAS', nit: '900123456-7', email: 'a@b.co' });
    expect(supplier.rows[0]!.deletedAt).toBeInstanceOf(Date); // inactivo en Compras → oculto en Inventario
  });
});
