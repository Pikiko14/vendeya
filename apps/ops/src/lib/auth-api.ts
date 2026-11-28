import { CSRF_HEADER, http } from './api';
import type { LoginResponse, MeResponse, TokenResponse } from './types';

const withCsrf = { headers: CSRF_HEADER, withCredentials: true } as const;

export const authApi = {
  login: (email: string, password: string) => http.post<LoginResponse>('/auth/login', { email, password }),
  verifyMfa: (mfaToken: string, code: string) => http.post<TokenResponse>('/auth/mfa/verify', { mfaToken, code }),
  refresh: () => http.post<TokenResponse>('/auth/refresh', undefined, withCsrf),
  logout: () => http.post<void>('/auth/logout', undefined, withCsrf),
  me: () => http.get<MeResponse>('/auth/me'),
  switchMerchant: (merchantId: string) => http.post<TokenResponse>('/auth/switch-merchant', { merchantId }),
};
