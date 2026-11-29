<script setup lang="ts">
const props = defineProps<{ phone: string | null; storeName: string; message?: string; label?: string }>();
const href = computed(() => waLink(props.phone, props.message || `Hola ${props.storeName}, vi su catálogo y quiero hacer un pedido.`));
</script>

<template>
  <a
    v-if="href"
    :href="href"
    target="_blank"
    rel="noopener noreferrer"
    class="group flex h-14 w-14 items-center justify-center rounded-full text-white shadow-xl ring-4 ring-white/40 transition hover:scale-105 active:scale-95"
    style="background: #128c4b"
    :aria-label="label || 'Escríbenos por WhatsApp'"
    :title="label || 'Escríbenos por WhatsApp'"
  >
    <WhatsAppIcon class="h-7 w-7" />
  </a>
</template>
