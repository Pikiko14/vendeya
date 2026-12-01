<script setup lang="ts">
import { X } from 'lucide-vue-next';

/**
 * Diálogo accesible: aria-modal, foco atrapado, Esc para cerrar, devuelve el foco al cerrar.
 * side = right (drawer), bottom (hoja en móvil) o center (modal).
 * Se teletransporta a <body>: lleva la clase de alcance de la tienda (vy-store) para que el CSS
 * personalizado (siempre con prefijo .vy-store) también aplique al carrito, menú y diálogos.
 */
const scope = STORE_SCOPE;
const props = withDefaults(defineProps<{ open: boolean; title: string; side?: 'right' | 'center' | 'bottom'; wide?: boolean }>(), { side: 'center', wide: false });
const emit = defineEmits<{ close: [] }>();
const panel = ref<HTMLElement | null>(null);
const titleId = useId();
let lastFocus: HTMLElement | null = null;

const focusables = () =>
  Array.from(panel.value?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? []).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );

function onKey(e: KeyboardEvent) {
  if (!props.open) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    emit('close');
  } else if (e.key === 'Tab') {
    const els = focusables();
    if (!els.length) return;
    const first = els[0]!;
    const last = els[els.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
}

watch(
  () => props.open,
  async (open) => {
    if (import.meta.server) return;
    if (open) {
      lastFocus = document.activeElement as HTMLElement | null;
      document.documentElement.style.overflow = 'hidden';
      document.addEventListener('keydown', onKey);
      await nextTick();
      (panel.value?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.value)?.focus();
    } else {
      document.documentElement.style.overflow = '';
      document.removeEventListener('keydown', onKey);
      lastFocus?.focus?.();
    }
  },
);
onBeforeUnmount(() => {
  if (import.meta.client) {
    document.removeEventListener('keydown', onKey);
    document.documentElement.style.overflow = '';
  }
});

const panelClass = computed(() => {
  if (props.side === 'right') return 'inset-y-0 right-0 h-full w-full max-w-md rounded-l-theme-lg';
  if (props.side === 'bottom') return 'inset-x-0 bottom-0 max-h-[88dvh] w-full rounded-t-theme-lg sm:inset-x-auto sm:left-1/2 sm:bottom-auto sm:top-1/2 sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-theme-lg';
  return `left-1/2 top-1/2 max-h-[88dvh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-theme-lg ${props.wide ? 'max-w-2xl' : 'max-w-lg'}`;
});
const enterFrom = computed(() => (props.side === 'right' ? 'translate-x-full' : props.side === 'bottom' ? 'translate-y-full sm:translate-y-0 sm:opacity-0' : 'opacity-0 scale-95'));
</script>

<template>
  <Teleport to="body">
    <Transition enter-active-class="transition duration-200" leave-active-class="transition duration-150" enter-from-class="opacity-0" leave-to-class="opacity-0">
      <div v-if="open" class="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]" :class="scope" aria-hidden="true" @click="emit('close')" />
    </Transition>
    <Transition
      enter-active-class="transition duration-300 ease-out"
      leave-active-class="transition duration-200 ease-in"
      :enter-from-class="enterFrom"
      :leave-to-class="enterFrom"
    >
      <div
        v-if="open"
        ref="panel"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        tabindex="-1"
        class="fixed z-50 flex flex-col overflow-hidden bg-bg text-ink shadow-2xl focus:outline-none"
        :class="[panelClass, scope]"
      >
        <header class="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h2 :id="titleId" class="text-lg font-bold">{{ title }}</h2>
          <button type="button" class="icon-btn -mr-2" aria-label="Cerrar" data-autofocus @click="emit('close')">
            <X class="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        <div class="flex-1 overflow-y-auto overscroll-contain">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="border-t border-line bg-bg px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <slot name="footer" />
        </footer>
      </div>
    </Transition>
  </Teleport>
</template>
