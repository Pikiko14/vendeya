import { http } from '@/lib/api';
import type { Paged } from '@/lib/types';

export interface VariantInfo {
  id: string;
  sku: string;
  title: string;
  barcode: string | null;
  product: { id: string; name: string };
}

export interface StockRow {
  id: string;
  variantId: string;
  locationId: string;
  onHand: number;
  reserved: number;
  minStock: number;
  avgCost: number;
  available: number;
  value: number;
  low: boolean;
  variant: VariantInfo;
}

export interface Movement {
  id: string;
  variantId: string;
  locationId: string;
  type: string;
  quantity: number;
  unitCost: number | null;
  balanceAfter: number;
  referenceType: string | null;
  referenceId: string | null;
  lot: string | null;
  note: string | null;
  createdAt: string;
  variant?: VariantInfo;
}

export interface Supplier {
  id: string;
  name: string;
  nit: string | null;
  phone: string | null;
  email: string | null;
  /** Tercero contable enlazado (Compras y gastos → Proveedores). */
  thirdPartyId?: string | null;
  /** Tiene NIT y está listo para facturas de compra y retenciones. */
  fiscalReady?: boolean;
}

export interface Entry {
  id: string;
  locationId: string;
  supplierId: string | null;
  reference: string | null;
  notes: string | null;
  total: number;
  createdAt: string;
  _count?: { items: number };
  items?: { id: string; variantId: string; quantity: number; unitCost: string | number; lot: string | null; expiresAt: string | null }[];
}

export type AdjustmentStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export interface Adjustment {
  id: string;
  locationId: string;
  variantId: string;
  quantity: number;
  type: 'ADJUSTMENT' | 'WASTE' | 'INITIAL';
  reason: string;
  status: AdjustmentStatus;
  countId: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export type TransferStatus = 'IN_TRANSIT' | 'RECEIVED' | 'CANCELLED';
export interface Transfer {
  id: string;
  fromLocationId: string;
  toLocationId: string;
  status: TransferStatus;
  notes: string | null;
  createdAt: string;
  receivedAt: string | null;
  items: { id: string; variantId: string; quantity: number }[];
}

export interface StockCount {
  id: string;
  locationId: string;
  status: 'OPEN' | 'CLOSED';
  notes: string | null;
  createdAt: string;
  closedAt: string | null;
  _count?: { items: number };
  items?: { id: string; variantId: string; expected: number; counted: number | null; difference: number | null; variant?: VariantInfo }[];
  adjustments?: unknown[];
}

export interface StockAlert {
  variantId: string;
  locationId: string;
  onHand: number;
  reserved: number;
  minStock: number;
  available: number;
  soldLast30: number;
  suggestedReorder: number;
  status: 'OUT' | 'LOW';
  variant?: VariantInfo;
}

export interface Lot {
  id: string;
  variantId: string;
  locationId: string;
  lot: string;
  expiresAt: string | null;
  quantity: number;
}

export const inventoryApi = {
  stock: (params: Record<string, unknown>) => http.get<Paged<StockRow>>('/inventory/stock', { params }),
  setMin: (variantId: string, locationId: string, minStock: number) => http.put(`/inventory/stock/${variantId}/${locationId}/min`, { minStock }),
  movements: (params: Record<string, unknown>) => http.get<Paged<Movement>>('/inventory/movements', { params }),
  alerts: () => http.get<StockAlert[]>('/inventory/alerts'),
  expiring: (days: number) => http.get<Lot[]>('/inventory/expiring', { params: { days } }),
  suppliers: () => http.get<Supplier[]>('/inventory/suppliers'),
  createSupplier: (b: Partial<Supplier>) => http.post<Supplier>('/inventory/suppliers', b),
  updateSupplier: (id: string, b: Partial<Supplier>) => http.patch<Supplier>(`/inventory/suppliers/${id}`, b),
  deleteSupplier: (id: string) => http.delete(`/inventory/suppliers/${id}`),
  entries: (params: Record<string, unknown>) => http.get<Paged<Entry>>('/inventory/entries', { params }),
  entry: (id: string) => http.get<Entry>(`/inventory/entries/${id}`),
  createEntry: (b: { locationId: string; supplierId?: string; reference?: string; notes?: string; items: { variantId: string; quantity: number; unitCost: number; lot?: string; expiresAt?: string }[] }) =>
    http.post<Entry>('/inventory/entries', b),
  adjustments: (status?: AdjustmentStatus) => http.get<Adjustment[]>('/inventory/adjustments', { params: status ? { status } : {} }),
  adjust: (b: { locationId: string; variantId: string; quantity: number; type: 'ADJUSTMENT' | 'WASTE' | 'INITIAL'; reason: string; unitCost?: number }) => http.post<Adjustment>('/inventory/adjustments', b),
  approve: (id: string) => http.post<Adjustment>(`/inventory/adjustments/${id}/approve`),
  reject: (id: string) => http.post<Adjustment>(`/inventory/adjustments/${id}/reject`),
  transfers: (status?: TransferStatus) => http.get<Transfer[]>('/inventory/transfers', { params: status ? { status } : {}, silent: true }),
  createTransfer: (b: { fromLocationId: string; toLocationId: string; notes?: string; items: { variantId: string; quantity: number }[] }) => http.post<Transfer>('/inventory/transfers', b),
  receive: (id: string) => http.post<Transfer>(`/inventory/transfers/${id}/receive`),
  cancelTransfer: (id: string) => http.post<Transfer>(`/inventory/transfers/${id}/cancel`),
  counts: () => http.get<StockCount[]>('/inventory/counts', { silent: true }),
  count: (id: string) => http.get<StockCount>(`/inventory/counts/${id}`),
  createCount: (b: { locationId: string; variantIds?: string[]; notes?: string }) => http.post<StockCount>('/inventory/counts', b),
  setCountItems: (id: string, items: { variantId: string; counted: number }[]) => http.put<StockCount>(`/inventory/counts/${id}/items`, { items }),
  closeCount: (id: string) => http.post<StockCount>(`/inventory/counts/${id}/close`),
  lookup: (code: string) => http.get<{ variant: VariantInfo & { price?: number }; saleUnit: { id: string; name: string; factor: number } | null }>('/inventory/lookup', { params: { code } }),
};

export const ADJUSTMENT_STATUS_LABELS: Record<AdjustmentStatus, string> = { PENDING: 'Pendiente', APPROVED: 'Aprobado', REJECTED: 'Rechazado' };
export const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = { IN_TRANSIT: 'En tránsito', RECEIVED: 'Recibido', CANCELLED: 'Cancelado' };

export const variantLabel = (v?: VariantInfo | null) => (v ? `${v.product.name}${v.title && v.title !== 'Única' ? ` · ${v.title}` : ''}` : 'Producto');
