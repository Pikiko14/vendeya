<script setup lang="ts">
import { TAX_DISCLAIMER, TAX_DISCLAIMER_SHORT } from '@vendeya/shared';
import { ExternalLink, Info } from 'lucide-vue-next';
import { DIAN_PORTAL_URL } from '../api';

/** Aviso obligatorio de la sección (constante compartida): VendeYa no presenta la declaración; el contador la revisa. */
withDefaults(defineProps<{ short?: boolean; text?: string | null }>(), { short: false, text: null });
</script>

<template>
  <aside class="flex gap-3 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm sm:p-4" aria-label="Aviso importante sobre las declaraciones" data-testid="tax-disclaimer">
    <Info class="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
    <div class="min-w-0 space-y-1">
      <p class="text-fg">{{ text || (short ? TAX_DISCLAIMER_SHORT : TAX_DISCLAIMER) }}</p>
      <a :href="DIAN_PORTAL_URL" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
        Ir al portal de la DIAN (MUISCA) <ExternalLink class="h-3 w-3" aria-hidden="true" /><span class="sr-only">(se abre en otra pestaña)</span>
      </a>
    </div>
  </aside>
</template>
