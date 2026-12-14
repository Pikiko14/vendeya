import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { TourStatus } from '@/lib/types';
import { useAuthStore } from '@/stores/auth';
import { tourLocalKey } from './tour';

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Estado del recorrido guiado: si está abierto y en qué paso va. Lo que el usuario ya vio se guarda en su cuenta. */
export const useTourStore = defineStore('tour', () => {
  const open = ref(false);
  const index = ref(0);
  /** Usuario al que ya se le ofreció en esta pestaña (si cierra sesión y entra otro, se le ofrece a ese). */
  let offeredTo: string | null = null;

  function start() {
    index.value = 0;
    open.value = true;
  }

  /** Se ofrece solo una vez por usuario: si ya lo terminó o lo saltó (en cualquier equipo), no vuelve a salir. */
  function offerIfNew() {
    const auth = useAuthStore();
    const user = auth.user;
    if (offeredTo === user?.id || open.value || !user || !auth.currentMerchantId || auth.onboardingPending) return;
    if (user.tourStatus || readLocal(tourLocalKey(user.id))) return;
    offeredTo = user.id;
    start();
  }

  async function finish(status: TourStatus) {
    open.value = false;
    const auth = useAuthStore();
    const id = auth.user?.id;
    if (!id) return;
    try {
      localStorage.setItem(tourLocalKey(id), status);
    } catch {
      /* almacenamiento bloqueado: queda solo en el servidor */
    }
    await auth.setTourStatus(status).catch(() => undefined);
  }

  return { open, index, start, offerIfNew, finish };
});
