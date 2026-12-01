import { BadRequestException, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { LIMITS } from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProductsService } from './products.service';
import { ProductDto } from './products.dto';
import { detectType } from '../storage/images';
import { stripXlsxComments } from './xlsx-sanitize';

const HEADERS = ['Nombre', 'Categoría', 'Marca', 'Descripción', 'SKU', 'Código de barras', 'Atributos', 'Precio', 'Precio oferta', 'Costo', 'IVA', 'Etiquetas', 'Estado'];

export type ImportRowError = { row: number; errors: string[] };

/** Neutraliza fórmulas al exportar (CSV/Excel injection). */
function safeCell(v: unknown) {
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) return `'${v}`;
  return v;
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if ('text' in v && typeof v.text === 'string') return v.text;
    if ('result' in v) return String(v.result ?? '');
    if ('richText' in v) return v.richText.map((r) => r.text).join('');
    return '';
  }
  return String(v).trim();
}

function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of s.split(';').map((p) => p.trim()).filter(Boolean)) {
    const [k, v] = part.split(':').map((x) => x?.trim());
    if (k && v) out[k.slice(0, 30)] = v.slice(0, 30);
  }
  return out;
}

const toInt = (s: string) => {
  const n = Number(String(s).replace(/[$.\s]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n) : NaN;
};

@Injectable()
export class ImportExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly audit: AuditService,
  ) {}

  async template(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Productos');
    ws.addRow(HEADERS).font = { bold: true };
    ws.addRow(['Camiseta básica', 'Camisetas', 'Andina', 'Algodón 100%', 'CAM-NEG-M', '7701234567890', 'Talla:M;Color:Negro', 45000, '', 18000, 19, 'algodon,basica', 'ACTIVE']);
    ws.addRow(['Camiseta básica', 'Camisetas', 'Andina', 'Algodón 100%', 'CAM-NEG-L', '', 'Talla:L;Color:Negro', 45000, 39900, 18000, 19, '', 'ACTIVE']);
    ws.columns.forEach((c) => (c.width = 18));
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  async export(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Productos');
    ws.addRow(HEADERS).font = { bold: true };
    const variants = await this.prisma.db.variant.findMany({
      where: { deletedAt: null, product: { deletedAt: null } },
      include: { product: { include: { category: { select: { name: true } } } } },
      orderBy: [{ product: { name: 'asc' } }, { sku: 'asc' }],
      take: 50_000,
    });
    for (const v of variants) {
      const attrs = Object.entries(v.attributes as Record<string, string>).map(([k, x]) => `${k}:${x}`).join(';');
      ws.addRow(
        [v.product.name, v.product.category?.name ?? '', v.product.brand ?? '', v.product.description ?? '', v.sku, v.barcode ?? '', attrs, v.price, v.salePrice ?? '', v.cost ? Number(v.cost) : '', v.product.taxRate, v.product.tags.join(','), v.product.status].map(safeCell),
      );
    }
    ws.columns.forEach((c) => (c.width = 18));
    await this.audit.log('product.export', 'Product', null, null, { rows: variants.length });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  /**
   * Importa productos desde Excel. Valida todas las filas y devuelve el reporte de errores por
   * fila; si `dryRun` es true no guarda nada. Agrupa filas con el mismo nombre como variantes.
   */
  async import(file: Buffer, dryRun: boolean) {
    if (file.length > 5 * 1024 * 1024) throw new BadRequestException('El archivo supera 5 MB');
    // XLSX es un ZIP: firma PK\x03\x04
    if (!(file[0] === 0x50 && file[1] === 0x4b && file[2] === 0x03 && file[3] === 0x04) || detectType(file)) {
      throw new BadRequestException('El archivo debe ser Excel (.xlsx)');
    }
    let wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(file as unknown as ArrayBuffer);
    } catch {
      // Reintento sin notas de celda (ExcelJS falla con algunos comentarios). Ver xlsx-sanitize.ts.
      try {
        wb = new ExcelJS.Workbook();
        await wb.xlsx.load((await stripXlsxComments(file)) as unknown as ArrayBuffer);
      } catch {
        throw new BadRequestException('No pudimos leer el archivo Excel');
      }
    }
    const ws = wb.worksheets[0];
    if (!ws) throw new BadRequestException('El archivo no tiene hojas');
    if (ws.rowCount > LIMITS.maxImportRows + 1) throw new BadRequestException(`Máximo ${LIMITS.maxImportRows} filas`);
    const header = (ws.getRow(1).values as ExcelJS.CellValue[]).slice(1).map((v) => cellText(v).toLowerCase());
    const col = (name: string) => header.indexOf(name.toLowerCase()) + 1;
    if (!col('Nombre') || !col('Precio')) throw new BadRequestException('Faltan columnas obligatorias: Nombre y Precio');

    const categories = await this.prisma.db.category.findMany({ where: { deletedAt: null }, select: { id: true, name: true } });
    const catByName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
    const groups = new Map<string, { rows: number[]; dto: ProductDto }>();
    const errors: ImportRowError[] = [];
    const skusSeen = new Set<string>();

    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const get = (n: string) => (col(n) ? cellText(row.getCell(col(n)).value) : '');
      const name = get('Nombre');
      if (!name && !get('Precio')) continue;
      const rowErrors: string[] = [];
      if (name.length < 2 || name.length > 120) rowErrors.push('Nombre inválido (2 a 120 caracteres)');
      const price = toInt(get('Precio'));
      if (!Number.isInteger(price) || price < 0 || price > 100_000_000) rowErrors.push('Precio inválido');
      const salePriceRaw = get('Precio oferta');
      const salePrice = salePriceRaw ? toInt(salePriceRaw) : null;
      if (salePrice !== null && (!Number.isInteger(salePrice) || salePrice >= price)) rowErrors.push('Precio de oferta debe ser menor al precio');
      const costRaw = get('Costo');
      const cost = costRaw ? toInt(costRaw) : null;
      if (cost !== null && !Number.isInteger(cost)) rowErrors.push('Costo inválido');
      const taxRaw = get('IVA');
      const taxRate = taxRaw ? Number(taxRaw.replace('%', '')) : 0;
      if (![0, 5, 19].includes(taxRate)) rowErrors.push('IVA debe ser 0, 5 o 19');
      const sku = get('SKU');
      if (sku && !/^[A-Za-z0-9._-]{1,40}$/.test(sku)) rowErrors.push('SKU inválido');
      if (sku && skusSeen.has(sku)) rowErrors.push('SKU repetido en el archivo');
      if (sku) skusSeen.add(sku);
      const barcode = get('Código de barras');
      if (barcode && !/^[0-9A-Za-z-]{4,30}$/.test(barcode)) rowErrors.push('Código de barras inválido');
      const status = get('Estado') || 'ACTIVE';
      if (!['ACTIVE', 'HIDDEN', 'SOLD_OUT', 'ON_DEMAND', 'PRESALE'].includes(status)) rowErrors.push('Estado inválido');
      const catName = get('Categoría');
      if (catName && !catByName.has(catName.toLowerCase())) rowErrors.push(`La categoría "${catName}" no existe`);
      if (rowErrors.length) {
        errors.push({ row: r, errors: rowErrors });
        continue;
      }
      const attrs = parseAttrs(get('Atributos'));
      const key = name.toLowerCase();
      const g = groups.get(key) ?? {
        rows: [],
        dto: {
          name,
          categoryId: catName ? catByName.get(catName.toLowerCase()) : undefined,
          brand: get('Marca') || undefined,
          description: get('Descripción') || undefined,
          taxRate,
          status,
          tags: get('Etiquetas').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 20),
          attributes: [],
          variants: [],
        } as ProductDto,
      };
      g.rows.push(r);
      for (const [k, v] of Object.entries(attrs)) {
        let a = g.dto.attributes!.find((x) => x.name === k);
        if (!a) g.dto.attributes!.push((a = { name: k, values: [] }));
        if (!a.values.includes(v)) a.values.push(v);
      }
      g.dto.variants!.push({ attributes: attrs, sku: sku || undefined, barcode: barcode || undefined, price, salePrice, cost });
      groups.set(key, g);
    }

    const existingSkus = await this.prisma.db.variant.findMany({ where: { sku: { in: [...skusSeen] } }, select: { sku: true } });
    for (const e of existingSkus) {
      for (const g of groups.values()) {
        const idx = g.dto.variants!.findIndex((v) => v.sku === e.sku);
        if (idx >= 0) errors.push({ row: g.rows[idx], errors: [`El SKU ${e.sku} ya existe`] });
      }
    }

    let created = 0;
    if (!dryRun && !errors.length) {
      for (const g of groups.values()) {
        // Solo se generan las combinaciones presentes en el archivo.
        g.dto.attributes = g.dto.attributes!.length ? g.dto.attributes : undefined;
        try {
          await this.products.create({ ...g.dto, basePrice: g.dto.variants![0].price, generateMatrix: false });
          created++;
        } catch (e) {
          errors.push({ row: g.rows[0], errors: [(e as Error).message] });
        }
      }
      await this.audit.log('product.import', 'Product', null, null, { products: created, rows: [...groups.values()].reduce((s, g) => s + g.rows.length, 0) });
    }
    return { dryRun, valid: errors.length === 0, products: groups.size, created, errors: errors.sort((a, b) => a.row - b.row) };
  }
}
