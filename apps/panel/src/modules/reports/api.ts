import { http } from '@/lib/api';

export interface DashboardKpis {
  salesToday: number;
  confirmedToday: number;
  ordersToday: number;
  pendingOrders: number;
  openConversations: number;
  lowStockItems: number;
  last7Days: SalesDay[];
}

export interface SalesDay {
  date: string;
  orders: number;
  revenue: number;
  cost: number;
  margin: number;
  units: number;
  avgTicket: number;
}

export interface SalesGroup {
  key: string;
  label: string | null;
  orders: number;
  revenue: number;
  cost: number;
  units: number;
  margin: number;
  marginPct: number;
}

export type SalesDimension = 'TOTAL' | 'LOCATION' | 'CHANNEL' | 'PRODUCT' | 'SELLER';

export const reportsApi = {
  dashboard: () => http.get<DashboardKpis>('/reports/dashboard', { silent: true }),
  salesByDay: (from: string, to: string) => http.get<SalesDay[]>('/reports/sales', { params: { from, to, by: 'TOTAL' } }),
  salesBy: (from: string, to: string, by: Exclude<SalesDimension, 'TOTAL'>) => http.get<SalesGroup[]>('/reports/sales', { params: { from, to, by } }),
  noMovement: (days: number) => http.get<{ id: string; name: string; onHand: number; value: number }[]>('/reports/no-movement', { params: { days } }),
  valuation: () => http.get<{ locations: { locationId: string; name: string; units: number; value: number }[]; totalValue: number; totalUnits: number }>('/reports/valuation'),
  funnel: (from: string, to: string) => http.get<{ visits: number; carts: number; checkouts: number; orders: number; conversionPct: number }>('/reports/funnel', { params: { from, to } }),
  campaigns: () => http.get<{ id: string; name: string; recipientsCount: number; estimatedCost: number; sentAt: string | null; byStatus: Record<string, number> }[]>('/reports/campaigns'),
};

/** AAAA-MM-DD en hora de Colombia. */
export function bogotaIso(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(d);
}

export function daysAgoIso(n: number) {
  return bogotaIso(new Date(Date.now() - n * 86_400_000));
}

/** "2026-11-28" → "28/11". */
export const shortDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
