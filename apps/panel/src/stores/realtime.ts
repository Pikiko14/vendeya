import { defineStore } from 'pinia';
import { io, type Socket } from 'socket.io-client';
import { onBeforeUnmount, ref } from 'vue';
import { useAuthStore } from './auth';

export type RealtimeEvent = 'message.created' | 'conversation.updated' | 'order.created' | 'order.status' | 'payment.created' | 'channel.status' | 'einvoice.status';
type Handler = (payload: Record<string, string>) => void;

/**
 * Tiempo real (Socket.IO). Los eventos solo traen IDs: cada vista vuelve a consultar por REST,
 * donde el backend aplica permisos. El token se lee de memoria en cada (re)conexión.
 */
export const useRealtimeStore = defineStore('realtime', () => {
  const connected = ref(false);
  let socket: Socket | null = null;
  const handlers = new Map<RealtimeEvent, Set<Handler>>();
  const EVENTS: RealtimeEvent[] = ['message.created', 'conversation.updated', 'order.created', 'order.status', 'payment.created', 'channel.status', 'einvoice.status'];

  function start() {
    const auth = useAuthStore();
    // Bodegueros no reciben eventos (el servidor los rechaza).
    if (socket || !auth.accessToken || !auth.currentMerchantId || auth.hasRole('WAREHOUSE')) return;
    let serverDrops = 0;
    socket = io({
      path: '/api/socket.io',
      transports: ['websocket', 'polling'],
      auth: (cb) => cb({ token: useAuthStore().accessToken ?? '' }),
      reconnectionDelayMax: 10_000,
    });
    socket.on('connect', () => {
      connected.value = true;
      setTimeout(() => {
        if (connected.value) serverDrops = 0;
      }, 30_000);
    });
    socket.on('disconnect', async (reason) => {
      connected.value = false;
      // El servidor cierra el socket cuando vence el token de acceso: se renueva y se reconecta.
      if (reason === 'io server disconnect' && socket) {
        if (++serverDrops > 3) return; // evita bucles si el servidor rechaza la conexión
        const token = await useAuthStore().refresh();
        if (token) socket.connect();
      }
    });
    for (const ev of EVENTS) socket.on(ev, (payload: Record<string, string>) => handlers.get(ev)?.forEach((h) => h(payload)));
  }

  function stop() {
    socket?.removeAllListeners();
    socket?.disconnect();
    socket = null;
    connected.value = false;
  }

  function restart() {
    stop();
    start();
  }

  function on(ev: RealtimeEvent, h: Handler) {
    if (!handlers.has(ev)) handlers.set(ev, new Set());
    handlers.get(ev)!.add(h);
    return () => handlers.get(ev)?.delete(h);
  }

  return { connected, start, stop, restart, on };
});

/** Suscripción con limpieza automática al desmontar el componente. */
export function useRealtime(ev: RealtimeEvent, h: Handler) {
  const off = useRealtimeStore().on(ev, h);
  onBeforeUnmount(off);
}
