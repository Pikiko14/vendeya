<script setup lang="ts">
import { Camera, CameraOff, Keyboard, X } from 'lucide-vue-next';
import { onBeforeUnmount, onMounted, ref } from 'vue';

/**
 * Lector con la cámara trasera (BarcodeDetector API: Chrome/Edge en Android). Si no hay soporte o
 * se niega el permiso, queda el campo manual (también sirve para lectores Bluetooth/USB).
 */
const props = withDefaults(defineProps<{ autoStart?: boolean }>(), { autoStart: false });
const emit = defineEmits<{ detected: [code: string] }>();

interface Detector {
  detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]>;
}
type DetectorCtor = new (opts?: { formats?: string[] }) => Detector;

const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
const video = ref<HTMLVideoElement | null>(null);
const active = ref(false);
const manual = ref('');
const error = ref<string | null>(null);
let stream: MediaStream | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastCode = '';
let lastAt = 0;

async function start() {
  error.value = null;
  if (!supported) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    active.value = true;
    await new Promise((r) => setTimeout(r, 0));
    if (!video.value) return stop();
    video.value.srcObject = stream;
    await video.value.play();
    const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
    const detector = new Ctor({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'] });
    const tick = async () => {
      if (!active.value || !video.value) return;
      try {
        const code = (await detector.detect(video.value))[0]?.rawValue?.trim();
        // Evita disparar el mismo código varias veces seguidas.
        if (code && (code !== lastCode || Date.now() - lastAt > 2500)) {
          lastCode = code;
          lastAt = Date.now();
          submit(code);
        }
      } catch {
        /* cuadro sin código */
      }
      timer = setTimeout(tick, 250);
    };
    void tick();
  } catch {
    stop();
    error.value = 'No pudimos usar la cámara. Revisa el permiso o escribe el código.';
  }
}

function stop() {
  if (timer) clearTimeout(timer);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  active.value = false;
}

function submit(raw: string) {
  const code = raw.trim();
  if (!/^[0-9A-Za-z._-]{2,40}$/.test(code)) {
    error.value = 'Código inválido';
    return;
  }
  error.value = null;
  if (navigator.vibrate) navigator.vibrate(60);
  manual.value = '';
  emit('detected', code);
}

onMounted(() => {
  if (props.autoStart) void start();
});
onBeforeUnmount(stop);
</script>

<template>
  <div class="space-y-3">
    <div v-if="active" class="relative overflow-hidden rounded-2xl bg-black">
      <video ref="video" class="aspect-[4/3] w-full object-cover" muted playsinline aria-label="Vista de la cámara" />
      <div class="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80" aria-hidden="true" />
      <button class="absolute right-2 top-2 rounded-full bg-black/60 p-2 text-white" aria-label="Apagar cámara" @click="stop"><X class="h-5 w-5" /></button>
      <p class="absolute inset-x-0 bottom-2 flex items-center justify-center gap-1.5 text-sm text-white/80"><Camera class="h-4 w-4" /> Apunta al código</p>
    </div>
    <button v-else-if="supported" class="btn-primary w-full" @click="start"><Camera class="h-5 w-5" /> Escanear con la cámara</button>
    <p v-else class="flex items-center gap-2 rounded-xl bg-muted p-3 text-sm text-fg-muted">
      <CameraOff class="h-4 w-4 shrink-0" /> Este navegador no lee códigos con la cámara. Escríbelo o usa un lector.
    </p>
    <p v-if="error" class="text-sm font-medium text-danger" role="alert">{{ error }}</p>
    <form class="flex gap-2" @submit.prevent="manual.trim() && submit(manual)">
      <label class="relative flex-1">
        <span class="sr-only">Código de barras o SKU</span>
        <Keyboard class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
        <input v-model="manual" class="input pl-11" placeholder="Código de barras o SKU" autocomplete="off" enterkeyhint="search" />
      </label>
      <button type="submit" class="btn-secondary">Buscar</button>
    </form>
  </div>
</template>
