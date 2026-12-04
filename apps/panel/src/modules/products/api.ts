import type { ProductStatus, SaleChannel, TaxCode } from '@vendeya/shared';
import { api, http } from '@/lib/api';
import { uploadFile } from '@/lib/download';
import type { Paged } from '@/lib/types';

export interface Attribute {
  name: string;
  values: string[];
}

export interface VariantRow {
  id?: string;
  attributes: Record<string, string>;
  title?: string;
  sku?: string;
  barcode?: string | null;
  price: number;
  salePrice?: number | null;
  saleStartsAt?: string | null;
  saleEndsAt?: string | null;
  cost?: number | null;
  active?: boolean;
  prices?: { priceListId: string; price: number }[];
  stockLevels?: { locationId: string; onHand: number; reserved: number; minStock: number; avgCost: string | number }[];
}

export interface SaleUnit {
  id?: string;
  name: string;
  factor: number;
  price?: number | null;
  barcode?: string | null;
  isDefault?: boolean;
}

export interface ProductImage {
  id: string;
  url: string | null;
  thumbUrl: string | null;
  blurDataUrl: string | null;
  sortOrder: number;
  /** Foto de referencia generada con IA. */
  aiGenerated?: boolean;
}

export type SoldOutBehavior = 'HIDE' | 'SHOW' | 'WAITLIST';

export interface Product {
  id: string;
  name: string;
  slug: string;
  brand: string | null;
  description: string | null;
  tags: string[];
  attributes: Attribute[];
  status: ProductStatus;
  onDemandDays: number | null;
  presaleUntil: string | null;
  taxRate: number;
  /** Tratamiento tributario para facturación electrónica (IVA 19 %, exento, excluido, INC…). */
  taxCode?: TaxCode | null;
  soldOutBehavior: SoldOutBehavior;
  lowStockThreshold: number | null;
  trackLots: boolean;
  channels: SaleChannel[];
  availableDays: number[];
  availableFrom: number | null;
  availableTo: number | null;
  locationIds: string[];
  featured: boolean;
  categoryId: string | null;
  category: { id: string; name: string } | null;
  images: ProductImage[];
  saleUnits: SaleUnit[];
  variants: (VariantRow & { id: string; sku: string; title: string })[];
}

export interface ProductListItem {
  id: string;
  name: string;
  slug: string;
  brand: string | null;
  status: ProductStatus;
  featured: boolean;
  taxRate: number;
  updatedAt: string;
  category: { id: string; name: string } | null;
  thumbUrl: string | null;
  blurDataUrl: string | null;
  priceFrom: number;
  variants: { id: string; sku: string; title: string; barcode: string | null; price: number; salePrice: number | null; active: boolean; onHand: number; available: number }[];
}

export type ProductInput = Partial<Omit<Product, 'id' | 'slug' | 'category' | 'images' | 'variants' | 'saleUnits'>> & {
  name: string;
  variants?: VariantRow[];
  saleUnits?: SaleUnit[];
  basePrice?: number;
  baseCost?: number;
  generateMatrix?: boolean;
};

export interface Category {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  sortOrder: number;
  /** Imagen opcional (URL firmada), miniatura cuadrada de 480 px y desenfoque mínimo (data URL). */
  imageUrl?: string | null;
  imageThumbUrl?: string | null;
  imageBlur?: string | null;
  _count: { products: number };
  children: Category[];
}

export interface CategoryImage {
  imageUrl: string | null;
  imageThumbUrl: string | null;
  imageBlur: string | null;
}

/** Roles que pueden crear, editar y cambiar la imagen de las categorías (igual que el API). */
export const CATEGORY_EDITOR_ROLES = ['OWNER', 'ADMIN', 'WAREHOUSE'] as const;

export interface PriceList {
  id: string;
  name: string;
  code: string;
  isDefault: boolean;
  _count: { prices: number };
}

export interface PriceRow {
  variantId: string;
  priceListId: string;
  price: number;
  variant: { id: string; sku: string; title: string; price: number; product: { name: string } };
}

export interface ImportResult {
  dryRun: boolean;
  valid: boolean;
  products: number;
  created: number;
  errors: { row: number; errors: string[] }[];
}

export interface LibraryProduct {
  barcode: string;
  name: string;
  brand: string | null;
  description: string | null;
  category: string | null;
}

export const productsApi = {
  list: (params: Record<string, unknown>) => http.get<Paged<ProductListItem>>('/products', { params }),
  get: (id: string) => http.get<Product>(`/products/${id}`),
  create: (body: ProductInput) => http.post<Product>('/products', body),
  update: (id: string, body: Partial<ProductInput>) => http.patch<Product>(`/products/${id}`, body),
  remove: (id: string) => http.delete(`/products/${id}`),
  addImage: (id: string, file: File) => uploadFile<ProductImage>(`/products/${id}/images`, file),
  removeImage: (id: string, imageId: string) => http.delete(`/products/${id}/images/${imageId}`),
  /** Foto con IA (plan Distribuidor, usa créditos). */
  aiImage: (id: string) => http.post<ProductImage>(`/ai/products/${id}/image`),
  /** Fotos con IA en segundo plano para los productos sin foto. */
  aiImagesBulk: (productIds?: string[]) => http.post<{ queued: number; credits: number; pending?: number; message?: string }>('/ai/products/images', { productIds }),
  reorderImages: (id: string, ids: string[]) => http.put(`/products/${id}/images/order`, { ids }),
  library: (barcode: string) => http.get<LibraryProduct>(`/library/${encodeURIComponent(barcode)}`, { silent: true }),
  importFile: (file: File, dryRun: boolean) => uploadFile<ImportResult>('/products/import', file, 'file', undefined, { dryRun: String(dryRun) }),
};

export const categoriesApi = {
  tree: () => http.get<Category[]>('/categories'),
  create: (body: { name: string; parentId?: string | null; sortOrder?: number }) => http.post<Category>('/categories', body),
  update: (id: string, body: { name: string; parentId?: string | null; sortOrder?: number }) => http.patch<Category>(`/categories/${id}`, body),
  remove: (id: string) => http.delete(`/categories/${id}`),
  /** Sube la imagen (ya recortada) como multipart `file`, informando el progreso (0–100). */
  uploadImage: async (id: string, file: Blob, onProgress?: (pct: number) => void) => {
    const fd = new FormData();
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg' : 'webp';
    fd.append('file', file, `categoria.${ext}`);
    const r = await api.post<CategoryImage>(`/categories/${id}/image`, fd, {
      timeout: 120_000,
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
      },
    });
    return r.data;
  },
  removeImage: (id: string) => http.delete(`/categories/${id}/image`),
};

export const priceListsApi = {
  list: () => http.get<PriceList[]>('/price-lists'),
  create: (body: { name: string; code: string }) => http.post<PriceList>('/price-lists', body),
  update: (id: string, body: { name: string; code: string }) => http.patch<PriceList>(`/price-lists/${id}`, body),
  remove: (id: string) => http.delete(`/price-lists/${id}`),
  prices: (id: string) => http.get<PriceRow[]>(`/price-lists/${id}/prices`),
  setPrices: (id: string, items: { variantId: string; price: number }[]) => http.put(`/price-lists/${id}/prices`, { items }),
  removePrice: (id: string, variantId: string) => http.delete(`/price-lists/${id}/prices/${variantId}`),
};

/** Aplana el árbol de categorías con sangría para selectores. */
export function flattenCategories(tree: Category[], depth = 0): { id: string; name: string; depth: number; label: string }[] {
  return tree.flatMap((c) => [{ id: c.id, name: c.name, depth, label: `${'— '.repeat(depth)}${c.name}` }, ...flattenCategories(c.children, depth + 1)]);
}

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
  ACTIVE: 'Activo',
  HIDDEN: 'Oculto',
  SOLD_OUT: 'Agotado',
  ON_DEMAND: 'Bajo pedido',
  PRESALE: 'Preventa',
};

export const SALE_CHANNEL_LABELS: Record<SaleChannel, string> = { CATALOG: 'Catálogo', B2B: 'Mayoristas (B2B)', BOT: 'Bot de WhatsApp' };

/** Combinaciones de la matriz de atributos (Talla × Color …). */
export function variantMatrix(attrs: Attribute[]): Record<string, string>[] {
  const valid = attrs.filter((a) => a.name.trim() && a.values.length);
  return valid.reduce<Record<string, string>[]>((acc, a) => acc.flatMap((combo) => a.values.map((v) => ({ ...combo, [a.name.trim()]: v }))), [{}]);
}

export const attrsKey = (a: Record<string, string>) =>
  Object.keys(a)
    .sort()
    .map((k) => `${k}=${a[k]}`)
    .join('|');
