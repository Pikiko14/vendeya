import '@fontsource-variable/inter';
import './styles/main.css';
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { configureApi } from './lib/api';
import { authApi } from './modules/auth/api';
import { router } from './router';
import { useAuthStore } from './stores/auth';
import { toast } from './stores/toast';
import { useUiStore } from './stores/ui';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);

const auth = useAuthStore(pinia);
const ui = useUiStore(pinia);

configureApi({
  getToken: () => auth.accessToken,
  refresh: () => auth.refresh(),
  onAuthFailure: () => {
    auth.clear();
    const current = router.currentRoute.value;
    if (!current.meta.public) void router.replace({ name: 'login', query: { redirect: current.fullPath } });
  },
  onApiError: (err) => {
    switch (err.code) {
      case 'PLAN_FEATURE_REQUIRED':
      case 'PLAN_LIMIT_REACHED':
        ui.showUpgrade({ message: err.messages.join('. '), feature: err.feature, resource: err.resource });
        break;
      case 'EMAIL_NOT_VERIFIED':
        toast.custom({
          variant: 'warning',
          title: 'Verifica tu correo',
          description: err.messages.join('. '),
          action: {
            label: 'Reenviar correo de verificación',
            onClick: () =>
              void authApi
                .resendVerification()
                .then(() => toast.success('Te enviamos un nuevo correo de verificación'))
                .catch(() => undefined),
          },
        });
        break;
      case 'RATE_LIMITED':
        toast.warning(err.messages[0] ?? 'Demasiadas solicitudes. Espera un momento.');
        break;
    }
  },
});

app.use(router);
app.mount('#app');
