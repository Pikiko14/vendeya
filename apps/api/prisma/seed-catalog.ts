import { Prisma, type PrismaClient } from '@prisma/client';
import { slugify, taxCodeFromRate } from '@vendeya/shared';
import { seedCommerce } from './seed-commerce';

type P = {
  name: string;
  category: string;
  brand?: string;
  description: string;
  price: number;
  cost: number;
  tax?: number;
  attributes?: Array<{ name: string; values: string[] }>;
  saleUnits?: Array<{ name: string; factor: number; price: number }>;
  barcode?: string;
  tags?: string[];
  featured?: boolean;
  sale?: number;
  status?: string;
  stock: [number, number];
  wholesale?: number;
};

const CATALOGS: Record<string, P[]> = {
  'moda-andina': [
    { name: 'Camiseta Básica Algodón', category: 'Camisetas', brand: 'Andina', description: 'Camiseta 100% algodón pima colombiano, corte regular.', price: 45000, cost: 18000, tax: 19, attributes: [{ name: 'Talla', values: ['S', 'M', 'L', 'XL'] }, { name: 'Color', values: ['Negro', 'Blanco', 'Azul'] }], tags: ['algodon', 'basica', 'camiseta'], featured: true, stock: [8, 5] },
    { name: 'Jean Mom Fit', category: 'Pantalones', brand: 'Andina', description: 'Jean tiro alto en denim rígido, lavado medio.', price: 129000, cost: 52000, tax: 19, attributes: [{ name: 'Talla', values: ['6', '8', '10', '12'] }], tags: ['jean', 'pantalon', 'denim'], featured: true, sale: 109000, stock: [4, 3] },
    { name: 'Vestido Midi Floral', category: 'Vestidos', brand: 'Andina', description: 'Vestido midi en viscosa con estampado floral.', price: 159000, cost: 61000, tax: 19, attributes: [{ name: 'Talla', values: ['S', 'M', 'L'] }], tags: ['vestido', 'floral'], featured: true, stock: [3, 2] },
    { name: 'Chaqueta de Jean Oversize', category: 'Chaquetas', brand: 'Andina', description: 'Chaqueta oversize en denim con botones metálicos.', price: 189000, cost: 78000, tax: 19, attributes: [{ name: 'Talla', values: ['S', 'M', 'L'] }], tags: ['chaqueta', 'jean'], stock: [2, 1] },
    { name: 'Sudadera con Capota', category: 'Buzos', brand: 'Andina', description: 'Buzo perchado con capota y bolsillo canguro.', price: 99000, cost: 39000, tax: 19, attributes: [{ name: 'Talla', values: ['S', 'M', 'L', 'XL'] }, { name: 'Color', values: ['Gris', 'Negro'] }], tags: ['buzo', 'sudadera', 'capota'], stock: [5, 4] },
    { name: 'Gorra Bordada Colombia', category: 'Accesorios', brand: 'Andina', description: 'Gorra de algodón con bordado frontal.', price: 39000, cost: 14000, tax: 19, tags: ['gorra', 'accesorio'], stock: [15, 10] },
    { name: 'Mochila Wayuu Mediana', category: 'Accesorios', brand: 'Artesanal', description: 'Mochila tejida a mano por artesanas wayuu de La Guajira.', price: 220000, cost: 120000, tax: 0, tags: ['mochila', 'wayuu', 'artesanal'], featured: true, stock: [2, 1] },
    { name: 'Sombrero Vueltiao 19 vueltas', category: 'Accesorios', brand: 'Artesanal', description: 'Sombrero vueltiao tradicional de caña flecha.', price: 180000, cost: 95000, tax: 0, tags: ['sombrero', 'vueltiao', 'artesanal'], stock: [1, 0] },
  ],
  'sabor-paisa': [
    { name: 'Bandeja Paisa', category: 'Platos fuertes', description: 'Frijoles, arroz, carne molida, chicharrón, chorizo, huevo, maduro, arepa y aguacate.', price: 38000, cost: 16000, tax: 0, tags: ['bandeja', 'paisa', 'almuerzo'], featured: true, stock: [40, 0] },
    { name: 'Sancocho Trifásico', category: 'Sopas', description: 'Sancocho de res, cerdo y pollo con yuca, papa y mazorca.', price: 32000, cost: 13000, tax: 0, tags: ['sancocho', 'sopa'], featured: true, stock: [25, 0] },
    { name: 'Ajiaco Santafereño', category: 'Sopas', description: 'Ajiaco con pollo, tres papas, guascas, crema y alcaparras.', price: 30000, cost: 12000, tax: 0, tags: ['ajiaco', 'sopa'], stock: [20, 0] },
    { name: 'Chicharrón Carnudo', category: 'Entradas', description: 'Chicharrón crocante con arepa y limón.', price: 18000, cost: 7000, tax: 0, tags: ['chicharron'], stock: [30, 0] },
    { name: 'Empanadas Paisas x6', category: 'Entradas', description: 'Seis empanadas de papa y carne con ají casero.', price: 12000, cost: 4500, tax: 0, tags: ['empanada'], featured: true, stock: [50, 0] },
    { name: 'Arepa de Chócolo con Queso', category: 'Entradas', description: 'Arepa dulce de maíz tierno con quesito antioqueño.', price: 9000, cost: 3500, tax: 0, tags: ['arepa', 'chocolo'], stock: [35, 0] },
    { name: 'Limonada de Coco', category: 'Bebidas', description: 'Limonada cremosa de coco natural.', price: 9500, cost: 3000, tax: 0, attributes: [{ name: 'Tamaño', values: ['Personal', 'Jarra'] }], tags: ['limonada', 'jugo', 'bebida'], stock: [60, 0] },
    { name: 'Gaseosa Postobón 400 ml', category: 'Bebidas', brand: 'Postobón', description: 'Gaseosa sabor manzana, colombiana o naranja.', price: 4000, cost: 2200, tax: 19, attributes: [{ name: 'Sabor', values: ['Manzana', 'Colombiana', 'Naranja'] }], tags: ['gaseosa', 'refresco', 'bebida'], stock: [48, 0] },
    { name: 'Natilla con Buñuelos', category: 'Postres', description: 'Postre tradicional: natilla casera y dos buñuelos.', price: 11000, cost: 4000, tax: 0, tags: ['postre', 'natilla', 'buñuelo'], stock: [15, 0] },
  ],
  'el-surtidor': [
    { name: 'Arroz Diana 500 g', category: 'Granos', brand: 'Diana', description: 'Arroz blanco premium.', price: 3200, cost: 2400, tax: 0, barcode: '7702511000014', saleUnits: [{ name: 'Paca x25', factor: 25, price: 75000 }], wholesale: 2900, tags: ['arroz', 'grano'], featured: true, stock: [600, 250] },
    { name: 'Aceite Premier 1 L', category: 'Aceites', brand: 'Premier', description: 'Aceite vegetal de soya.', price: 11500, cost: 9200, tax: 5, barcode: '7702109000017', saleUnits: [{ name: 'Caja x12', factor: 12, price: 129000 }], wholesale: 10800, tags: ['aceite'], featured: true, stock: [180, 60] },
    { name: 'Azúcar Manuelita 1 kg', category: 'Granos', brand: 'Manuelita', description: 'Azúcar blanca refinada.', price: 4800, cost: 3900, tax: 5, barcode: '7702406000014', saleUnits: [{ name: 'Paca x25', factor: 25, price: 112000 }], wholesale: 4500, tags: ['azucar', 'endulzante'], stock: [400, 120] },
    { name: 'Café Sello Rojo 500 g', category: 'Café', brand: 'Sello Rojo', description: 'Café tostado y molido tradicional.', price: 17900, cost: 14200, tax: 5, barcode: '7702032000016', saleUnits: [{ name: 'Caja x12', factor: 12, price: 204000 }], wholesale: 16900, tags: ['cafe', 'tinto'], featured: true, stock: [150, 40] },
    { name: 'Panela Redonda 500 g', category: 'Granos', brand: 'La Cañera', description: 'Panela pura de caña.', price: 2800, cost: 2000, tax: 0, saleUnits: [{ name: 'Paca x24', factor: 24, price: 62000 }], wholesale: 2550, tags: ['panela', 'agua de panela'], stock: [300, 100] },
    { name: 'Lenteja 500 g', category: 'Granos', brand: 'Diana', description: 'Lenteja seleccionada.', price: 3900, cost: 2900, tax: 0, saleUnits: [{ name: 'Paca x25', factor: 25, price: 90000 }], tags: ['lenteja', 'grano'], stock: [220, 80] },
    { name: 'Frijol Cargamanto 500 g', category: 'Granos', brand: 'Diana', description: 'Frijol cargamanto rojo.', price: 7800, cost: 6100, tax: 0, saleUnits: [{ name: 'Paca x25', factor: 25, price: 185000 }], tags: ['frijol', 'grano'], stock: [140, 50] },
    { name: 'Cerveza Águila Lata 330 ml', category: 'Bebidas', brand: 'Bavaria', description: 'Cerveza tipo lager.', price: 3300, cost: 2600, tax: 19, barcode: '7702004000013', saleUnits: [{ name: 'Six pack', factor: 6, price: 18500 }, { name: 'Caja x24', factor: 24, price: 70000 }], wholesale: 3000, tags: ['cerveza', 'pola', 'bebida'], featured: true, stock: [960, 240] },
    { name: 'Gaseosa Coca-Cola 1.5 L', category: 'Bebidas', brand: 'Coca-Cola', description: 'Gaseosa sabor original.', price: 6500, cost: 5100, tax: 19, saleUnits: [{ name: 'Paca x12', factor: 12, price: 72000 }], wholesale: 6000, tags: ['gaseosa', 'refresco', 'bebida'], stock: [288, 96] },
    { name: 'Atún Van Camps 170 g', category: 'Enlatados', brand: 'Van Camps', description: 'Atún en aceite.', price: 6900, cost: 5400, tax: 19, saleUnits: [{ name: 'Caja x48', factor: 48, price: 310000 }], tags: ['atun', 'enlatado'], stock: [240, 96] },
    { name: 'Jabón Rey Barra 300 g', category: 'Aseo', brand: 'Rey', description: 'Jabón azul para ropa.', price: 3500, cost: 2600, tax: 19, saleUnits: [{ name: 'Caja x24', factor: 24, price: 78000 }], tags: ['jabon', 'aseo'], stock: [200, 0] },
    { name: 'Papel Higiénico Familia x4', category: 'Aseo', brand: 'Familia', description: 'Papel higiénico doble hoja, paquete x4.', price: 8900, cost: 7000, tax: 19, saleUnits: [{ name: 'Fardo x12', factor: 12, price: 99000 }], tags: ['papel', 'aseo'], stock: [3, 0] },
  ],
};

const SYNONYMS = [
  { term: 'gaseosa', synonyms: ['refresco', 'soda', 'gaseosita'] },
  { term: 'cerveza', synonyms: ['pola', 'birra', 'fria', 'frías'] },
  { term: 'camiseta', synonyms: ['camisa', 'polo', 'franela', 'blusa'] },
  { term: 'buzo', synonyms: ['sudadera', 'saco', 'hoodie'] },
  { term: 'panela', synonyms: ['agua de panela', 'aguapanela'] },
  { term: 'cafe', synonyms: ['tinto', 'cafecito'] },
];

export async function seedCatalog(sys: PrismaClient, merchantId: string, slug: string, locationIds: string[], ownerId: string) {
  const items = CATALOGS[slug] ?? [];
  const categories = new Map<string, string>();
  const priceLists = await sys.priceList.findMany({ where: { merchantId } });
  const wholesale = priceLists.find((p) => p.code === 'WHOLESALE');
  const variantIds: string[] = [];
  let order = 0;
  for (const p of items) {
    if (!categories.has(p.category)) {
      const c = await sys.category.create({ data: { merchantId, name: p.category, slug: slugify(p.category), sortOrder: order++ } });
      categories.set(p.category, c.id);
    }
    const product = await sys.product.create({
      data: {
        merchantId,
        categoryId: categories.get(p.category),
        name: p.name,
        slug: slugify(p.name),
        brand: p.brand,
        description: p.description,
        tags: p.tags ?? [],
        attributes: (p.attributes ?? []) as never,
        taxRate: slug === 'sabor-paisa' ? 8 : (p.tax ?? 0),
        // Restaurante: impuesto al consumo (INC 8 %), no IVA.
        taxCode: slug === 'sabor-paisa' ? 'INC_8' : taxCodeFromRate(p.tax ?? 0),
        featured: !!p.featured,
        status: p.status ?? 'ACTIVE',
        soldOutBehavior: slug === 'moda-andina' ? 'WAITLIST' : 'SHOW',
        lowStockThreshold: slug === 'el-surtidor' ? 24 : 2,
        ...(slug === 'sabor-paisa' ? { availableFrom: 11 * 60, availableTo: 22 * 60 } : {}),
      },
    });
    await sys.saleUnit.create({ data: { merchantId, productId: product.id, name: 'Unidad', factor: 1, isDefault: true } });
    for (const su of p.saleUnits ?? []) await sys.saleUnit.create({ data: { merchantId, productId: product.id, ...su } });
    const combos = (p.attributes ?? []).reduce<Array<Record<string, string>>>((acc, a) => acc.flatMap((c) => a.values.map((v) => ({ ...c, [a.name]: v }))), [{}]);
    const prefix = slugify(p.name).split('-').slice(0, 2).map((w) => w.slice(0, 3)).join('-').toUpperCase();
    for (const [i, attrs] of combos.entries()) {
      const suffix = Object.values(attrs).map((v) => slugify(v).slice(0, 3).toUpperCase()).join('-');
      const variant = await sys.variant.create({
        data: {
          merchantId,
          productId: product.id,
          sku: [prefix, suffix].filter(Boolean).join('-') || `${prefix}-${i}`,
          barcode: combos.length === 1 ? p.barcode : undefined,
          title: Object.values(attrs).join(' / ') || 'Única',
          attributes: attrs,
          price: p.price,
          salePrice: p.sale ?? null,
          saleEndsAt: p.sale ? new Date(Date.now() + 10 * 86_400_000) : null,
          cost: new Prisma.Decimal(p.cost),
        },
      });
      variantIds.push(variant.id);
      if (wholesale && p.wholesale) await sys.price.create({ data: { merchantId, priceListId: wholesale.id, variantId: variant.id, price: p.wholesale } });
      // Stock inicial en cada sede con su movimiento de kardex (saldo inicial).
      for (const [li, locationId] of locationIds.entries()) {
        const qty = Math.max(0, (p.stock[li] ?? 0) - (combos.length > 4 ? i % 3 : 0));
        await sys.stockLevel.create({
          data: { merchantId, variantId: variant.id, locationId, onHand: qty, minStock: slug === 'el-surtidor' ? 24 : 1, avgCost: new Prisma.Decimal(p.cost) },
        });
        if (qty > 0) {
          await sys.inventoryMovement.create({
            data: { merchantId, variantId: variant.id, locationId, type: 'INITIAL', quantity: qty, balanceAfter: qty, unitCost: new Prisma.Decimal(p.cost), userId: ownerId, note: 'Saldo inicial (demo)' },
          });
        }
      }
    }
  }
  for (const s of SYNONYMS) await sys.synonym.create({ data: { merchantId, ...s } });
  await seedCommerce(sys, merchantId, slug, locationIds, ownerId);
}
