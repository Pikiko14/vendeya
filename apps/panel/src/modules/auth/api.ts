import { CSRF_HEADER, http } from '@/lib/api';
import type { AuthSession, LoginResponse, MeResponse, TokenResponse, TourStatus } from '@/lib/types';

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  businessName: string;
  businessType?: string;
  phone?: string;
  acceptTerms: true;
}

const withCsrf = { headers: CSRF_HEADER, withCredentials: true } as const;

export const authApi = {
  register: (body: RegisterInput) => http.post<TokenResponse & { merchantId: string }>('/auth/register', body),
  login: (email: string, password: string) => http.post<LoginResponse>('/auth/login', { email, password }, { silent: true }),
  verifyMfa: (mfaToken: string, code: string) => http.post<TokenResponse>('/auth/mfa/verify', { mfaToken, code }, { silent: true }),
  refresh: () => http.post<TokenResponse>('/auth/refresh', undefined, { ...withCsrf, silent: true }),
  logout: () => http.post<void>('/auth/logout', undefined, { ...withCsrf, silent: true }),
  me: () => http.get<MeResponse>('/auth/me'),
  /** Cambiar el nombre propio. */
  updateMe: (name: string) => http.patch<{ id: string; name: string }>('/auth/me', { name }),
  setTour: (status: TourStatus) => http.post<{ tourStatus: TourStatus; tourAt: string }>('/auth/me/tour', { status }),
  switchMerchant: (merchantId: string) => http.post<TokenResponse>('/auth/switch-merchant', { merchantId }),
  sessions: () => http.get<AuthSession[]>('/auth/sessions'),
  revokeSession: (id: string) => http.delete(`/auth/sessions/${id}`),
  changePassword: (currentPassword: string, newPassword: string) =>
    http.post<void>('/auth/change-password', { currentPassword, newPassword }),
  mfaSetup: () => http.post<{ otpauth: string; qrDataUrl: string; secret: string }>('/auth/mfa/setup'),
  mfaEnable: (code: string) => http.post<void>('/auth/mfa/enable', { code }),
  mfaDisable: (code: string, password: string) => http.post<void>('/auth/mfa/disable', { code, password }),
  resendVerification: () => http.post<void>('/auth/verify-email/resend'),
  verifyEmail: (token: string) => http.post<void>('/auth/verify-email', { token }, { silent: true }),
  forgotPassword: (email: string) => http.post<{ message: string }>('/auth/forgot-password', { email }),
  resetPassword: (token: string, password: string) => http.post<void>('/auth/reset-password', { token, password }, { silent: true }),
  acceptInvitation: (body: { token: string; name?: string; password: string }) =>
    http.post<TokenResponse>('/invitations/accept', body, { silent: true }),
};
