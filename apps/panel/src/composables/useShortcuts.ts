import { onBeforeUnmount, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useUiStore } from '@/stores/ui';
import { useNav } from './useNav';

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  return t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
}

/**
 * Atajos globales:
 *  - Ctrl/⌘ + K: búsqueda global (paleta de comandos)
 *  - "/": abrir búsqueda
 *  - "?": ver atajos
 *  - "g" y luego una tecla: ir a una sección (g i = Inicio, g c = Configuración…)
 *  - "[": contraer/expandir la barra lateral
 */
export function useShortcuts() {
  const ui = useUiStore();
  const router = useRouter();
  const nav = useNav();
  let pendingG = 0;

  function onKey(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      ui.commandOpen = !ui.commandOpen;
      return;
    }
    if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey || ui.commandOpen) return;
    if (document.querySelector('[role="dialog"]')) return;

    if (pendingG && Date.now() - pendingG < 1200) {
      pendingG = 0;
      const item = nav.items.value.find((i) => i.shortcut === e.key.toLowerCase());
      if (item) {
        e.preventDefault();
        void router.push(item.to);
      }
      return;
    }
    if (e.key === 'g') {
      pendingG = Date.now();
      return;
    }
    if (e.key === '/') {
      e.preventDefault();
      ui.commandOpen = true;
    } else if (e.key === '?') {
      e.preventDefault();
      ui.shortcutsOpen = true;
    } else if (e.key === '[') {
      ui.sidebarCollapsed = !ui.sidebarCollapsed;
    }
  }

  onMounted(() => window.addEventListener('keydown', onKey));
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
}
