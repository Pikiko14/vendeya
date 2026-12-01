import type { ThemeTokens } from '@vendeya/shared';
import { computed, ref, watch, type Ref } from 'vue';
import type { CustomCss, EditableSection } from './api';

/**
 * Historial del editor de diseño (deshacer / rehacer). Los cambios se agrupan con un pequeño
 * retardo; `commit()` registra el estado de inmediato (p. ej. al aplicar una plantilla).
 */
export function useDesignHistory(
  tokens: ThemeTokens,
  sections: Ref<EditableSection[]>,
  opts: { limit?: number; delay?: number; copy?: Ref<Record<string, string>>; customCss?: Ref<CustomCss | null> } = {},
) {
  const limit = opts.limit ?? 50;
  const delay = opts.delay ?? 300;
  const copy = opts.copy;
  const css = opts.customCss;
  const snapshot = () =>
    JSON.stringify({ tokens, sections: sections.value, ...(copy ? { copy: copy.value } : {}), ...(css ? { customCss: css.value } : {}) });
  const past = ref<string[]>([]);
  const future = ref<string[]>([]);
  const current = ref('');
  const saved = ref('');
  let restoring = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const dirty = computed(() => current.value !== saved.value);

  function commit() {
    clearTimeout(timer);
    const s = snapshot();
    if (s === current.value) return;
    past.value = [...past.value.slice(-(limit - 1)), current.value];
    future.value = [];
    current.value = s;
  }

  function restore(s: string) {
    clearTimeout(timer);
    restoring = true;
    const v = JSON.parse(s) as { tokens: ThemeTokens; sections: EditableSection[]; copy?: Record<string, string>; customCss?: CustomCss | null };
    // Quita claves opcionales que no existían en ese estado (p. ej. `preset`).
    for (const k of Object.keys(tokens) as (keyof ThemeTokens)[]) if (!(k in v.tokens)) delete tokens[k];
    Object.assign(tokens, v.tokens);
    sections.value = v.sections;
    if (copy) copy.value = v.copy ?? {};
    if (css) css.value = v.customCss ?? null;
    current.value = s;
    setTimeout(() => (restoring = false));
  }
  function undo() {
    commit();
    const prev = past.value.pop();
    if (prev === undefined) return;
    future.value.push(current.value);
    restore(prev);
  }
  function redo() {
    const next = future.value.pop();
    if (next === undefined) return;
    past.value.push(current.value);
    restore(next);
  }
  /** Marca el estado actual como publicado (punto de partida). */
  function markSaved(resetHistory = false) {
    clearTimeout(timer);
    current.value = saved.value = snapshot();
    if (resetHistory) {
      past.value = [];
      future.value = [];
    }
  }

  watch(
    [() => ({ ...tokens }), sections, () => copy?.value, () => css?.value],
    () => {
      if (restoring) return;
      clearTimeout(timer);
      timer = setTimeout(commit, delay);
    },
    { deep: true },
  );

  return { past, future, current, saved, dirty, commit, undo, redo, markSaved, snapshot };
}
