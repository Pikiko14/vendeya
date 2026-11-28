import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

export type ThemePref = 'light' | 'dark' | 'system';

function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* almacenamiento bloqueado: la preferencia dura solo esta visita */
  }
}

/** Preferencias de interfaz (no sensibles): tema, sidebar, paleta de comandos, diálogo de mejora. */
export const useUiStore = defineStore('ui', () => {
  const stored = readPref('vy-theme');
  const theme = ref<ThemePref>(stored === 'light' || stored === 'dark' ? stored : 'system');
  const sidebarCollapsed = ref(readPref('vy-sidebar') === '1');
  const commandOpen = ref(false);
  const shortcutsOpen = ref(false);
  const upgrade = ref<{ open: boolean; message?: string; feature?: string; resource?: string }>({ open: false });

  const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const isDark = ref(false);

  function apply() {
    isDark.value = theme.value === 'dark' || (theme.value === 'system' && !!media?.matches);
    if (typeof document !== 'undefined') document.documentElement.classList.toggle('dark', isDark.value);
  }

  media?.addEventListener?.('change', apply);
  watch(theme, (v) => {
    writePref('vy-theme', v);
    apply();
  });
  watch(sidebarCollapsed, (v) => writePref('vy-sidebar', v ? '1' : '0'));
  apply();

  function toggleTheme() {
    theme.value = isDark.value ? 'light' : 'dark';
  }

  function showUpgrade(opts: { message?: string; feature?: string; resource?: string } = {}) {
    upgrade.value = { open: true, ...opts };
  }

  return { theme, isDark, sidebarCollapsed, commandOpen, shortcutsOpen, upgrade, toggleTheme, showUpgrade };
});
