<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { X } from 'lucide-vue-next';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { cn } from '@/lib/utils';

const open = defineModel<boolean>('open', { default: false });
const props = withDefaults(
  defineProps<{
    title?: string;
    description?: string;
    size?: 'sm' | 'md' | 'lg' | 'xl';
    /** 'dialog' centrado o 'sheet' (panel lateral en escritorio, hoja inferior en celular). */
    variant?: 'dialog' | 'sheet';
    dismissible?: boolean;
  }>(),
  { size: 'md', variant: 'dialog', dismissible: true },
);

const panel = ref<HTMLElement | null>(null);
const titleId = useId();
const descId = useId();

function close() {
  if (props.dismissible) open.value = false;
}

useFocusTrap(panel, open, close);

const sizes = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' };

const panelClass = computed(() =>
  props.variant === 'sheet'
    ? cn(
        'fixed inset-x-0 bottom-0 max-h-[92dvh] rounded-t-2xl animate-slide-up',
        'md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-full md:rounded-none md:rounded-l-2xl',
        props.size === 'lg' || props.size === 'xl' ? 'md:max-w-2xl' : 'md:max-w-md',
      )
    : cn('relative w-full max-h-[90dvh] rounded-t-2xl sm:rounded-2xl animate-zoom-in', sizes[props.size]),
);
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-50">
      <div class="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px] animate-fade-in" aria-hidden="true" @click="close" />
      <div :class="variant === 'dialog' ? 'absolute inset-0 flex items-end justify-center sm:items-center sm:p-4 pointer-events-none' : ''">
        <div
          ref="panel"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="title ? titleId : undefined"
          :aria-describedby="description ? descId : undefined"
          tabindex="-1"
          :class="cn('pointer-events-auto flex flex-col border border-border bg-surface shadow-pop focus:outline-none', panelClass)"
        >
          <div v-if="title || $slots.header" class="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
            <slot name="header">
              <div>
                <h2 :id="titleId" class="text-base font-semibold text-fg">{{ title }}</h2>
                <p v-if="description" :id="descId" class="mt-0.5 text-sm text-fg-muted">{{ description }}</p>
              </div>
            </slot>
            <button
              v-if="dismissible"
              type="button"
              class="-mr-1 rounded-md p-1.5 text-fg-muted transition-colors hover:bg-muted hover:text-fg"
              aria-label="Cerrar"
              @click="close"
            >
              <X class="h-4 w-4" />
            </button>
          </div>
          <div class="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <slot />
          </div>
          <div
            v-if="$slots.footer"
            class="flex flex-col-reverse gap-2 border-t border-border px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end"
          >
            <slot name="footer" />
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
