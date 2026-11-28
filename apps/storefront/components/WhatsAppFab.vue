<script setup lang="ts">
const props = defineProps<{ phone: string | null; storeName: string; message?: string }>();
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
    aria-label="Escribir por WhatsApp"
  >
    <svg viewBox="0 0 32 32" class="h-7 w-7" fill="currentColor" aria-hidden="true">
      <path d="M16.04 3C9.4 3 4 8.4 4 15.04c0 2.12.56 4.2 1.62 6.02L4 29l8.13-1.6a12 12 0 0 0 3.9.65h.01C22.68 28.05 28 22.66 28 16.02 28 9.39 22.67 3 16.04 3Zm0 22.86h-.01a9.9 9.9 0 0 1-5.04-1.38l-.36-.21-4.82.95.98-4.7-.24-.38a9.84 9.84 0 0 1-1.52-5.28c0-5.46 4.45-9.9 9.92-9.9 5.47 0 9.9 4.46 9.9 9.9 0 5.48-4.44 9.99-9.81 9.99Zm5.43-7.4c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48a8.97 8.97 0 0 1-1.66-2.07c-.17-.3-.02-.46.13-.61.14-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.6-.92-2.2-.24-.58-.49-.5-.67-.5h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.47 1.07 2.88 1.21 3.08.15.2 2.1 3.2 5.08 4.49.71.3 1.27.49 1.7.63.72.23 1.37.2 1.88.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.18-1.41-.08-.13-.28-.2-.58-.35Z" />
    </svg>
  </a>
</template>
