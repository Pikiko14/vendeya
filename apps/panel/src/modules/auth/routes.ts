import type { PanelModule } from '../types';

export const authModule: PanelModule = {
  name: 'auth',
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('./pages/LoginPage.vue'),
      meta: { public: true, guestOnly: true, layout: 'auth', title: 'Iniciar sesión' },
    },
    {
      path: '/registro',
      name: 'register',
      component: () => import('./pages/RegisterPage.vue'),
      meta: { public: true, guestOnly: true, layout: 'auth', title: 'Crear cuenta' },
    },
    {
      path: '/olvide-contrasena',
      name: 'forgot-password',
      component: () => import('./pages/ForgotPasswordPage.vue'),
      meta: { public: true, guestOnly: true, layout: 'auth', title: 'Recuperar contraseña' },
    },
    {
      path: '/restablecer',
      name: 'reset-password',
      component: () => import('./pages/ResetPasswordPage.vue'),
      meta: { public: true, layout: 'auth', title: 'Restablecer contraseña' },
    },
    {
      path: '/verificar-correo',
      name: 'verify-email',
      component: () => import('./pages/VerifyEmailPage.vue'),
      meta: { public: true, layout: 'auth', title: 'Verificar correo' },
    },
    {
      path: '/invitacion',
      name: 'accept-invitation',
      component: () => import('./pages/AcceptInvitationPage.vue'),
      meta: { public: true, layout: 'auth', title: 'Aceptar invitación' },
    },
  ],
};
