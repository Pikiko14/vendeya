<script setup lang="ts">
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { LocateFixed } from 'lucide-vue-next';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

/** Centro por defecto: Bogotá. */
const DEFAULT_CENTER: [number, number] = [4.711, -74.0721];

const lat = defineModel<number | null | undefined>('lat');
const lng = defineModel<number | null | undefined>('lng');
const props = withDefaults(
  defineProps<{
    /** Radio en km para dibujar un círculo (zonas por radio). */
    radiusKm?: number | null;
    readonly?: boolean;
    height?: string;
    label?: string;
  }>(),
  { height: '280px', label: 'Mapa: haz clic para ubicar el punto' },
);

const el = ref<HTMLElement | null>(null);
const locating = ref(false);
let map: L.Map | null = null;
let marker: L.Marker | null = null;
let circle: L.Circle | null = null;

// Ícono estático con clase CSS (sin imágenes externas, estilos en línea ni contenido del usuario).
const icon = L.divIcon({
  className: '',
  html: '<span class="vy-map-pin"></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

function hasPoint() {
  return typeof lat.value === 'number' && typeof lng.value === 'number';
}

function sync(recenter = false) {
  if (!map) return;
  if (hasPoint()) {
    const p: [number, number] = [lat.value!, lng.value!];
    if (!marker) {
      marker = L.marker(p, { icon, draggable: !props.readonly, keyboard: !props.readonly, title: 'Ubicación' }).addTo(map);
      marker.on('dragend', () => {
        const ll = marker!.getLatLng();
        setPoint(ll.lat, ll.lng);
      });
    } else marker.setLatLng(p);
    if (props.radiusKm && props.radiusKm > 0) {
      const r = props.radiusKm * 1000;
      if (!circle) circle = L.circle(p, { radius: r, color: 'rgb(79,70,229)', weight: 2, fillOpacity: 0.12 }).addTo(map);
      else circle.setLatLng(p).setRadius(r);
    } else if (circle) {
      circle.remove();
      circle = null;
    }
    if (recenter) {
      if (circle) map.fitBounds(circle.getBounds(), { padding: [20, 20] });
      else map.setView(p, Math.max(map.getZoom(), 15));
    }
  } else {
    marker?.remove();
    marker = null;
    circle?.remove();
    circle = null;
  }
}

function setPoint(a: number, b: number) {
  lat.value = Math.round(a * 1e6) / 1e6;
  lng.value = Math.round(b * 1e6) / 1e6;
}

function locate() {
  if (!navigator.geolocation) return;
  locating.value = true;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      locating.value = false;
      setPoint(pos.coords.latitude, pos.coords.longitude);
      sync(true);
    },
    () => (locating.value = false),
    { enableHighAccuracy: true, timeout: 10_000 },
  );
}

onMounted(() => {
  if (!el.value) return;
  map = L.map(el.value, { zoomControl: true, attributionControl: true, scrollWheelZoom: false }).setView(
    hasPoint() ? [lat.value!, lng.value!] : DEFAULT_CENTER,
    hasPoint() ? 15 : 12,
  );
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap',
  }).addTo(map);
  if (!props.readonly) map.on('click', (e: L.LeafletMouseEvent) => setPoint(e.latlng.lat, e.latlng.lng));
  sync(true);
  // El contenedor puede montarse oculto (pestañas, diálogos): recalcular tamaño.
  setTimeout(() => map?.invalidateSize(), 200);
});

watch([lat, lng], () => sync(false));
watch(
  () => props.radiusKm,
  () => sync(true),
);

onBeforeUnmount(() => {
  map?.remove();
  map = null;
});
</script>

<template>
  <div class="relative overflow-hidden rounded-xl border border-border">
    <div ref="el" :style="{ height }" role="application" :aria-label="label" class="z-0" />
    <button
      v-if="!readonly"
      type="button"
      class="absolute right-2.5 top-2.5 z-[400] inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-fg shadow-sm hover:bg-muted"
      :disabled="locating"
      @click="locate"
    >
      <LocateFixed class="h-3.5 w-3.5" aria-hidden="true" />{{ locating ? 'Ubicando…' : 'Mi ubicación' }}
    </button>
    <p v-if="!readonly" class="border-t border-border bg-muted/40 px-3 py-1.5 text-xs text-fg-muted">
      {{ hasPoint() ? `Ubicación: ${lat}, ${lng} · Arrastra el marcador para ajustar.` : 'Haz clic en el mapa para marcar la ubicación.' }}
    </p>
  </div>
</template>
