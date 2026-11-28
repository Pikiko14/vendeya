import '@fontsource-variable/inter';
import './styles/main.css';
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import { registerSW } from 'virtual:pwa-register';
import App from './App.vue';
import { configureApi } from './lib/api';
import { initNetwork } from './lib/network';
import { router } from './router';
import { useAuthStore } from './stores/auth';
import { useDataStore } from './stores/data';
import { useDraftStore } from './stores/draft';
import { useSyncStore, watchConnectivity } from './stores/sync';

initNetwork();

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);

const auth = useAuthStore(pinia);

configureApi({
  getToken: () => auth.accessToken,
  refresh: () => auth.refresh(),
  onAuthFailure: () => {
    // Sesión vencida: se conserva la cola local (mismo usuario) y se pide ingresar de nuevo.
    auth.clearSession();
    const current = router.currentRoute.value;
    if (!current.meta.public) void router.replace({ name: 'login', query: { redirect: current.fullPath } });
  },
});

watchConnectivity();

void (async () => {
  const data = useDataStore(pinia);
  const sync = useSyncStore(pinia);
  await data.loadFromDb().catch(() => undefined);
  await useDraftStore(pinia).load().catch(() => undefined);
  await sync.init().catch(() => undefined);
  app.use(router);
  app.mount('#app');
  await auth.bootstrap();
  if (auth.isAuthenticated) void sync.sync({ forceData: !data.dataAt });
})();

// Service worker: app shell precacheado, se actualiza solo (registerType: 'autoUpdate').
if (import.meta.env.PROD) registerSW({ immediate: true });
