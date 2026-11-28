import { nextTick, onBeforeUnmount, watch, type Ref } from 'vue';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let openCount = 0;
/** Pila de trampas activas: solo la superior (último diálogo abierto) maneja el teclado. */
const stack: symbol[] = [];

/** Atrapa el foco dentro de `container` mientras `active` sea true, y lo devuelve al cerrar. */
export function useFocusTrap(container: Ref<HTMLElement | null>, active: Ref<boolean>, onEscape?: () => void) {
  let previous: HTMLElement | null = null;
  const token = Symbol('trap');

  function onKeydown(e: KeyboardEvent) {
    if (!active.value || !container.value || stack[stack.length - 1] !== token) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      onEscape?.();
      return;
    }
    if (e.key !== 'Tab') return;
    const nodes = Array.from(container.value.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
    if (!nodes.length) {
      e.preventDefault();
      return;
    }
    const first = nodes[0]!;
    const last = nodes[nodes.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function lockScroll(lock: boolean) {
    openCount = Math.max(0, openCount + (lock ? 1 : -1));
    document.body.style.overflow = openCount > 0 ? 'hidden' : '';
  }

  watch(
    active,
    async (on, wasOn) => {
      if (on) {
        previous = document.activeElement as HTMLElement | null;
        stack.push(token);
        document.addEventListener('keydown', onKeydown, true);
        lockScroll(true);
        await nextTick();
        const target =
          container.value?.querySelector<HTMLElement>('[autofocus], [data-autofocus]') ??
          container.value?.querySelector<HTMLElement>(FOCUSABLE) ??
          container.value;
        target?.focus();
      } else if (wasOn) {
        document.removeEventListener('keydown', onKeydown, true);
        stack.splice(stack.indexOf(token), 1);
        lockScroll(false);
        previous?.focus?.();
      }
    },
    { immediate: true },
  );

  onBeforeUnmount(() => {
    if (active.value) {
      document.removeEventListener('keydown', onKeydown, true);
      if (stack.includes(token)) stack.splice(stack.indexOf(token), 1);
      lockScroll(false);
    }
  });
}
