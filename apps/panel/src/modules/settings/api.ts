import type { Role } from '@vendeya/shared';
import { http } from '@/lib/api';
import type {
  AuditEntry,
  Closure,
  DeliveryZone,
  Holiday,
  Invitation,
  Location,
  LocationInput,
  Merchant,
  MerchantSettings,
  Paged,
  PaymentMethod,
  ScheduleItem,
  TeamMember,
  ZoneInput,
} from '@/lib/types';

export type MerchantPatch = Partial<
  Pick<Merchant, 'name' | 'legalIdType' | 'businessType' | 'slug' | 'onboardingStep' | 'onboardingDone'> & {
    legalId: string;
    phone: string;
    whatsappPhone: string;
    email: string;
    city: string;
  }
>;

export const merchantApi = {
  get: () => http.get<Merchant>('/merchant'),
  update: (body: MerchantPatch) => http.patch<Merchant>('/merchant', body),
  setPaymentMethods: (methods: PaymentMethod[]) => http.put<PaymentMethod[]>('/merchant/payment-methods', { methods }),
  setSettings: (body: MerchantSettings) => http.put<MerchantSettings>('/merchant/settings', body),
  setPaymentGateway: (body: { provider: 'WOMPI' | 'EPAYCO'; publicKey: string; privateKey: string; eventsSecret: string; integritySecret?: string }) =>
    http.put<{ provider: string; publicKey: string }>('/merchant/payment-gateway', body),
  holidays: (year: number) => http.get<Holiday[]>('/holidays', { params: { year } }),
};

export const locationsApi = {
  list: () => http.get<Location[]>('/locations'),
  get: (id: string) => http.get<Location>(`/locations/${id}`),
  create: (body: LocationInput) => http.post<Location>('/locations', body),
  update: (id: string, body: Partial<LocationInput>) => http.patch<Location>(`/locations/${id}`, body),
  remove: (id: string) => http.delete(`/locations/${id}`),
  setSchedules: (id: string, items: Omit<ScheduleItem, 'id'>[]) => http.put<Location>(`/locations/${id}/schedules`, { items }),
  addClosure: (id: string, body: { startsAt: string; endsAt: string; reason?: string }) => http.post<Closure>(`/locations/${id}/closures`, body),
  removeClosure: (id: string, closureId: string) => http.delete(`/locations/${id}/closures/${closureId}`),
};

export const zonesApi = {
  list: () => http.get<DeliveryZone[]>('/zones'),
  create: (body: Partial<ZoneInput>) => http.post<DeliveryZone>('/zones', body),
  update: (id: string, body: Partial<ZoneInput>) => http.patch<DeliveryZone>(`/zones/${id}`, body),
  remove: (id: string) => http.delete(`/zones/${id}`),
};

export const teamApi = {
  list: () => http.get<{ members: TeamMember[]; invitations: Invitation[] }>('/users'),
  invite: (body: { email: string; role: Role; locationIds: string[] }) => http.post<Invitation>('/users/invitations', body),
  revokeInvitation: (id: string) => http.delete(`/users/invitations/${id}`),
  update: (id: string, body: { role?: Role; allLocations?: boolean; locationIds?: string[] }) => http.patch<TeamMember>(`/users/${id}`, body),
  remove: (id: string) => http.delete(`/users/${id}`),
};

export const auditApi = {
  list: (params: { page: number; pageSize: number; q?: string }) => http.get<Paged<AuditEntry>>('/audit', { params }),
};
