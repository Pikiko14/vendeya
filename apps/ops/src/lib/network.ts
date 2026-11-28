import { computed, reactive } from 'vue';

/**
 * Estado de conectividad. `simulatedOffline` es un interruptor de pruebas que solo aparece con
 * `?debugOffline=1` en la URL: hace que el cliente HTTP falle como si no hubiera red.
 */
const DEBUG_KEY = 'vy-ops-debug-offline';

function readFlag(key: string): boolean {
  try {
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export const network = reactive({
  browserOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
  simulatedOffline: false,
  debugEnabled: false,
});

export const isOnline = computed(() => network.browserOnline && !network.simulatedOffline);

export function initNetwork() {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  if (params.get('debugOffline') === '1') {
    try {
      sessionStorage.setItem(`${DEBUG_KEY}-enabled`, '1');
    } catch {
      /* sin almacenamiento */
    }
  }
  network.debugEnabled = readFlag(`${DEBUG_KEY}-enabled`);
  network.simulatedOffline = network.debugEnabled && readFlag(DEBUG_KEY);
  window.addEventListener('online', () => (network.browserOnline = true));
  window.addEventListener('offline', () => (network.browserOnline = false));
}

export function setSimulatedOffline(v: boolean) {
  network.simulatedOffline = v;
  try {
    sessionStorage.setItem(DEBUG_KEY, v ? '1' : '0');
  } catch {
    /* sin almacenamiento */
  }
}

/** Callbacks a ejecutar cuando se recupera la conexión (real o simulada). */
const listeners = new Set<() => void>();
export function onBackOnline(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function emitBackOnline() {
  for (const fn of listeners) fn();
}
