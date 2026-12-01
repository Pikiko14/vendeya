import { onScopeDispose, ref, watch } from 'vue';
import type { CssIssue } from './api';

export type CssServerStatus = 'idle' | 'checking' | 'ok' | 'rejected' | 'unavailable';

/**
 * Validación en vivo del CSS personalizado.
 * 1. En el navegador, con retardo corto, con `sanitizeStoreCss` (cargado bajo demanda con `import()`).
 * 2. Si pasa, confirma en el servidor (fuente de verdad: conoce el origen real de las imágenes) con
 *    un retardo mayor. Si el endpoint falla (red, plan), se queda con el resultado local.
 */
export function useCssCheck(opts: {
  source: () => string;
  /** false: no valida (sin plan o sin permiso) y no hay errores. */
  active: () => boolean;
  assetsOrigin: () => string | null;
  server?: (source: string) => Promise<{ ok: boolean; errors: CssIssue[] }>;
  delay?: number;
  serverDelay?: number;
}) {
  const issues = ref<CssIssue[]>([]);
  const checking = ref(false);
  const serverStatus = ref<CssServerStatus>('idle');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let serverTimer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  async function runLocal(src: string, n: number) {
    const { checkCss } = await import('./cssCheck');
    if (n !== seq) return;
    const r = checkCss(src, opts.assetsOrigin());
    issues.value = r.errors;
    checking.value = false;
    if (r.ok && opts.server) {
      serverStatus.value = 'checking';
      serverTimer = setTimeout(() => void runServer(src, n), opts.serverDelay ?? 900);
    }
  }

  async function runServer(src: string, n: number) {
    try {
      const r = await opts.server!(src);
      if (n !== seq) return;
      if (!r.ok && r.errors?.length) {
        issues.value = r.errors;
        serverStatus.value = 'rejected';
      } else serverStatus.value = 'ok';
    } catch {
      if (n === seq) serverStatus.value = 'unavailable';
    }
  }

  /** Revalida ya (sin esperar el retardo). */
  async function check() {
    clearTimeout(timer);
    clearTimeout(serverTimer);
    const n = ++seq;
    const src = opts.source();
    serverStatus.value = 'idle';
    if (!opts.active() || !src.trim()) {
      issues.value = [];
      checking.value = false;
      return;
    }
    checking.value = true;
    try {
      await runLocal(src, n);
    } catch {
      if (n === seq) checking.value = false;
    }
  }

  function schedule() {
    clearTimeout(timer);
    clearTimeout(serverTimer);
    seq++;
    if (!opts.active() || !opts.source().trim()) {
      issues.value = [];
      checking.value = false;
      serverStatus.value = 'idle';
      return;
    }
    checking.value = true;
    timer = setTimeout(() => void check(), opts.delay ?? 300);
  }

  /** Errores devueltos por el servidor al publicar (p. ej. el origen de una imagen no permitido). */
  function setServerIssues(list: CssIssue[]) {
    clearTimeout(timer);
    clearTimeout(serverTimer);
    seq++;
    checking.value = false;
    issues.value = list;
    serverStatus.value = 'rejected';
  }

  watch([opts.source, opts.active], schedule, { immediate: true });
  onScopeDispose(() => {
    clearTimeout(timer);
    clearTimeout(serverTimer);
  });

  return { issues, checking, serverStatus, check, setServerIssues };
}
