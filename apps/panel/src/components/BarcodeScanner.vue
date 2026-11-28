<script setup lang="ts">
import { Camera, Keyboard } from 'lucide-vue-next';
import { onBeforeUnmount, ref, watch } from 'vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';
import Input from './ui/Input.vue';

/**
 * Lector de códigos de barras con la cámara (BarcodeDetector API, Chrome/Android/Edge).
 * Si el navegador no la soporta o se niega el permiso, permite escribir el código.
 */
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ detected: [code: string] }>();

interface Detector {
  detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]>;
}
type DetectorCtor = new (opts?: { formats?: string[] }) => Detector;

const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window;
const video = ref<HTMLVideoElement | null>(null);
const manual = ref('');
const error = ref<string | null>(null);
let stream: MediaStream | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

async function start() {
  error.value = null;
  if (!supported) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (!video.value) return;
    video.value.srcObject = stream;
    await video.value.play();
    const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
    const detector = new Ctor({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'] });
    const tick = async () => {
      if (!open.value || !video.value) return;
      try {
        const codes = await detector.detect(video.value);
        const code = codes[0]?.rawValue?.trim();
        if (code) return done(code);
      } catch {
        /* cuadro sin código */
      }
      timer = setTimeout(tick, 250);
    };
    void tick();
  } catch {
    error.value = 'No pudimos usar la cámara. Revisa el permiso del navegador o escribe el código.';
  }
}

function stop() {
  if (timer) clearTimeout(timer);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

function done(code: string) {
  if (!/^[0-9A-Za-z._-]{2,40}$/.test(code)) {
    error.value = 'Código inválido';
    return;
  }
  stop();
  open.value = false;
  manual.value = '';
  emit('detected', code);
}

watch(open, (v) => (v ? setTimeout(start, 50) : stop()));
onBeforeUnmount(stop);
</script>

<template>
  <Dialog v-model:open="open" title="Escanear código de barras" size="sm">
    <div class="space-y-4">
      <div v-if="supported" class="relative overflow-hidden rounded-xl bg-black">
        <video ref="video" class="aspect-[4/3] w-full object-cover" muted playsinline aria-label="Vista de la cámara" />
        <div class="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80" aria-hidden="true" />
        <p class="absolute inset-x-0 bottom-2 flex items-center justify-center gap-1.5 text-xs text-white/80"><Camera class="h-3.5 w-3.5" /> Apunta al código</p>
      </div>
      <Alert v-else variant="info">Tu navegador no permite leer códigos con la cámara. Usa un lector USB o escribe el código.</Alert>
      <Alert v-if="error" variant="warning">{{ error }}</Alert>
      <form class="flex gap-2" @submit.prevent="manual.trim() && done(manual.trim())">
        <Input v-model="manual" placeholder="Escribe o escanea con lector USB" aria-label="Código de barras" inputmode="numeric" data-autofocus class="flex-1">
          <template #leading><Keyboard class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <Button type="submit">Usar</Button>
      </form>
    </div>
  </Dialog>
</template>
