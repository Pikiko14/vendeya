import { computed, onScopeDispose, ref, watch } from 'vue';

export type AutosaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'invalid';

/**
 * Autoguardado con retardo: cada cambio de `source()` (una huella serializada del diseño) programa
 * un guardado `delay` ms después del último cambio. `flush()` guarda de inmediato (al salir de la
 * página, perder el foco o antes de publicar). Nunca hay dos guardados simultáneos.
 */
export function useAutosave(opts: {
  source: () => string;
  canSave: () => boolean;
  save: () => Promise<string | Date | void>;
  delay?: number;
}) {
  const delay = opts.delay ?? 1500;
  const status = ref<AutosaveStatus>('idle');
  const savedAt = ref<Date | null>(null);
  const lastSaved = ref<string>('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight: Promise<boolean> | null = null;
  let enabled = false;

  const unsaved = computed(() => status.value === 'saving' || opts.source() !== lastSaved.value);

  function schedule() {
    clearTimeout(timer);
    if (!enabled) return;
    if (opts.source() === lastSaved.value) {
      if (status.value !== 'error' && status.value !== 'saving') status.value = savedAt.value ? 'saved' : 'idle';
      return;
    }
    status.value = opts.canSave() ? 'pending' : 'invalid';
    timer = setTimeout(() => void flush(), delay);
  }

  async function flush(): Promise<boolean> {
    clearTimeout(timer);
    while (inflight) await inflight;
    const snap = opts.source();
    if (snap === lastSaved.value) {
      if (status.value !== 'error') status.value = savedAt.value ? 'saved' : 'idle';
      return true;
    }
    if (!opts.canSave()) {
      status.value = 'invalid';
      return false;
    }
    status.value = 'saving';
    inflight = (async () => {
      try {
        const at = await opts.save();
        lastSaved.value = snap;
        savedAt.value = at ? new Date(at) : new Date();
        status.value = 'saved';
        return true;
      } catch {
        status.value = 'error';
        return false;
      } finally {
        inflight = null;
      }
    })();
    const ok = await inflight;
    if (ok && opts.source() !== lastSaved.value) schedule();
    return ok;
  }

  /** Marca el estado actual como guardado (al cargar o después de publicar/descartar). */
  function markSaved(at: string | Date | null = null) {
    clearTimeout(timer);
    lastSaved.value = opts.source();
    savedAt.value = at ? new Date(at) : null;
    status.value = at ? 'saved' : 'idle';
    enabled = true;
  }

  /** Cancela el guardado programado y espera el que esté en curso (antes de publicar o descartar). */
  async function settle() {
    clearTimeout(timer);
    while (inflight) await inflight;
  }

  watch(opts.source, schedule);
  onScopeDispose(() => clearTimeout(timer));

  return { status, savedAt, unsaved, flush, markSaved, schedule, settle };
}

/** "hace un momento", "hace 3 min", "hace 2 h"… */
export function timeAgo(d: Date | null, now = Date.now()): string {
  if (!d) return '';
  const s = Math.max(0, Math.round((now - d.getTime()) / 1000));
  if (s < 45) return 'hace un momento';
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  return `el ${d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}`;
}
