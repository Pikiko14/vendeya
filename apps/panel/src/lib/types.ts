import type { PaymentMethodCode, PlanCode, PlanFeature, Role } from '@vendeya/shared';

export interface MeUser {
  id: string;
  email: string;
  name: string;
  phone?: string | null;
  emailVerifiedAt: string | null;
  mfaEnabled: boolean;
  isPlatformAdmin: boolean;
  /** Recorrido guiado del panel: null si aún no lo ha visto. */
  tourStatus?: TourStatus | null;
  tourAt?: string | null;
}

export type TourStatus = 'COMPLETED' | 'SKIPPED';

export interface MeMerchant {
  id: string;
  name: string;
  slug: string;
  logoKey?: string | null;
  onboardingDone: boolean;
  role: Role;
}

export interface EffectivePlan {
  id: string;
  code: PlanCode;
  name: string;
  features: PlanFeature[];
  maxLocations: number | null;
  maxSkus: number | null;
  maxUsers: number | null;
  maxPriceLists: number | null;
  maxWhatsappNumbers: number | null;
  campaignRecipientsMonthly: number | null;
  aiCreditsMonthly: number | null;
  subscriptionStatus: string;
}

export interface MeResponse {
  user: MeUser;
  merchants: MeMerchant[];
  currentMerchantId: string | null;
  role: Role | null;
  plan: EffectivePlan | null;
  mfaRecommended: boolean;
  mfaEnforced: boolean;
}

export interface TokenResponse {
  accessToken: string;
  expiresIn: number;
}

export type LoginResponse = TokenResponse | { mfaRequired: true; mfaToken: string };

export interface AuthSession {
  id: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
}

export type LegalIdType = 'NIT' | 'CC';

export interface PaymentMethod {
  code: PaymentMethodCode;
  enabled: boolean;
  accountName?: string;
  accountKey?: string;
  instructions?: string;
}

export interface MerchantSettings {
  reservationMinutes?: number;
  lowStockThreshold?: number;
  conversationRetentionDays?: number;
  closedBehavior?: 'SCHEDULED' | 'CLOSED';
  adjustmentApprovalThreshold?: number;
  autoAssignConversations?: boolean;
  slaMinutes?: number;
}

export interface Merchant {
  id: string;
  name: string;
  slug: string;
  legalIdType: LegalIdType;
  legalId: string | null;
  businessType: string;
  logoKey: string | null;
  phone: string | null;
  email: string | null;
  whatsappPhone: string | null;
  city: string | null;
  status: string;
  onboardingStep: number;
  onboardingDone: boolean;
  paymentMethods: PaymentMethod[];
  settings: MerchantSettings;
  customDomain: string | null;
  customDomainVerified: boolean;
  paymentGateway: { provider: 'WOMPI' | 'EPAYCO'; publicKey: string } | null;
  createdAt: string;
}

export interface ScheduleItem {
  id?: string;
  weekday: number;
  opensAt: number;
  closesAt: number;
}

export interface Closure {
  id: string;
  startsAt: string;
  endsAt: string;
  reason: string | null;
}

export type LocationType = 'STORE' | 'WAREHOUSE';

export interface Location {
  id: string;
  name: string;
  type: LocationType;
  sellsToPublic: boolean;
  address: string | null;
  city: string | null;
  neighborhood: string | null;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  openOnHolidays: boolean;
  active: boolean;
  createdAt: string;
  schedules: ScheduleItem[];
  closures: Closure[];
  status?: { open: boolean; reason?: string };
}

export type LocationInput = Partial<Omit<Location, 'id' | 'createdAt' | 'schedules' | 'closures' | 'status'>> & { name: string };

export type ZoneType = 'NEIGHBORHOODS' | 'RADIUS';

export interface DeliveryZone {
  id: string;
  name: string;
  locationId: string | null;
  type: ZoneType;
  neighborhoods: string[];
  centerLat: number | null;
  centerLng: number | null;
  radiusKm: number | null;
  cost: number;
  minOrder: number;
  etaMinutes: number;
  active: boolean;
}

export type ZoneInput = Omit<DeliveryZone, 'id'>;

export interface TeamMember {
  id: string;
  role: Role;
  allLocations: boolean;
  locationIds: string[];
  user: { id: string; name: string; email: string; mfaEnabled: boolean; lastLoginAt: string | null };
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  locationIds: string[];
  expiresAt: string;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  userId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  createdAt: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

export interface Holiday {
  date: string;
  name: string;
}
