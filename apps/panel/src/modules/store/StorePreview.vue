<script setup lang="ts">
import { derivePalette, formatCOP, type ThemeTokens } from '@vendeya/shared';
import { Clock, CreditCard, MapPin, Menu, MessageCircle, Minus, Plus, Search, ShoppingBag, Star, Truck } from 'lucide-vue-next';
import { computed } from 'vue';
import { initials } from '@/lib/utils';
import type { EditableSection } from './api';

/** Vista previa en vivo del catálogo público a partir de los tokens (sin CSS arbitrario). */
const props = defineProps<{
  tokens: ThemeTokens;
  sections: EditableSection[];
  device: 'phone' | 'desktop';
  storeName: string;
  logoUrl?: string | null;
  products: { id: string; name: string; price: number; thumbUrl: string | null; category?: string | null }[];
}>();

const p = computed(() => derivePalette(props.tokens));
const dark = computed(() => props.tokens.mode === 'dark');
const radius = computed(() => `${props.tokens.radius}px`);
const gap = computed(() => ({ compact: '0.5rem', comfortable: '0.875rem', spacious: '1.25rem' })[props.tokens.density]);
const cols = computed(() => (props.device === 'phone' ? (props.tokens.template === 'boutique' ? 1 : 2) : props.tokens.template === 'boutique' ? 3 : 4));
const sample = computed(() =>
  props.products.length
    ? props.products
    : [
        { id: '1', name: 'Producto destacado', price: 39900, thumbUrl: null, category: 'Novedades' },
        { id: '2', name: 'Producto de temporada', price: 54900, thumbUrl: null, category: 'Novedades' },
        { id: '3', name: 'Básico infaltable', price: 24900, thumbUrl: null, category: 'Básicos' },
        { id: '4', name: 'Edición limitada', price: 89900, thumbUrl: null, category: 'Básicos' },
      ],
);
const visible = computed(() => props.sections.filter((s) => s.enabled));

const cardStyle = computed(() => {
  const base: Record<string, string> = { borderRadius: radius.value, background: p.value.surface, color: p.value.text, overflow: 'hidden' };
  if (props.tokens.cardStyle === 'shadow') base.boxShadow = dark.value ? '0 2px 10px rgb(0 0 0 / .5)' : '0 2px 10px rgb(15 23 42 / .10)';
  if (props.tokens.cardStyle === 'border') base.border = `1px solid ${p.value.border}`;
  if (props.tokens.cardStyle === 'minimal') base.background = 'transparent';
  return base;
});
const btn = computed(() => ({ background: p.value.primary, color: p.value.onPrimary, borderRadius: radius.value }));
const byCategory = computed(() => {
  const m = new Map<string, typeof sample.value>();
  for (const x of sample.value) m.set(x.category ?? 'Productos', [...(m.get(x.category ?? 'Productos') ?? []), x]);
  return [...m.entries()];
});
const countdown = (endsAt?: string) => {
  if (!endsAt) return '02d 14h 30m';
  const ms = Math.max(new Date(endsAt).getTime() - Date.now(), 0);
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return `${String(d).padStart(2, '0')}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
};
</script>

<template>
  <div
    :class="device === 'phone' ? 'mx-auto w-[360px] rounded-[2.2rem] border-[10px] border-slate-900 shadow-pop' : 'w-full rounded-xl border border-border shadow-pop'"
    class="overflow-hidden bg-slate-900"
  >
    <div v-if="device === 'desktop'" class="flex items-center gap-1.5 bg-slate-800 px-3 py-2" aria-hidden="true">
      <span class="h-2.5 w-2.5 rounded-full bg-red-400" /><span class="h-2.5 w-2.5 rounded-full bg-amber-400" /><span class="h-2.5 w-2.5 rounded-full bg-green-400" />
      <span class="ml-3 flex-1 truncate rounded bg-slate-700 px-2 py-0.5 text-[10px] text-slate-300">vendeya.co/t/tu-tienda</span>
    </div>
    <div
      class="relative h-[620px] overflow-y-auto"
      :style="{ background: p.background, color: p.text, fontFamily: `'${tokens.fontBody}', system-ui, sans-serif` }"
      role="img"
      :aria-label="`Vista previa de la tienda con plantilla ${tokens.template}`"
    >
      <!-- Encabezado -->
      <header class="sticky top-0 z-10 flex items-center gap-2 px-4 py-3" :style="{ background: p.surface, borderBottom: `1px solid ${p.border}` }">
        <Menu v-if="device === 'phone'" class="h-4 w-4" />
        <img v-if="logoUrl" :src="logoUrl" alt="" class="h-8 w-8 object-cover" :style="{ borderRadius: radius }" />
        <span v-else class="flex h-8 w-8 items-center justify-center text-xs font-bold" :style="{ ...btn, borderRadius: radius }">{{ initials(storeName) }}</span>
        <span class="truncate text-sm font-semibold" :style="{ fontFamily: `'${tokens.fontHeading}', serif` }">{{ storeName }}</span>
        <span class="ml-auto flex items-center gap-3">
          <Search class="h-4 w-4" />
          <span class="relative"><ShoppingBag class="h-4 w-4" /><span class="absolute -right-1.5 -top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full text-[8px] font-bold" :style="{ background: p.accent, color: p.onAccent }">2</span></span>
        </span>
      </header>

      <div class="p-4" :style="{ display: 'grid', gap }">
        <template v-for="s in visible" :key="s.id">
          <section v-if="s.type === 'hero'" class="relative overflow-hidden" :style="{ borderRadius: radius, background: p.primarySoft, minHeight: device === 'phone' ? '180px' : '240px' }">
            <img v-if="s.mediaUrl" :src="s.mediaUrl" alt="" class="absolute inset-0 h-full w-full object-cover" />
            <div :class="['relative flex h-full flex-col justify-end p-5', s.mediaUrl && 'bg-gradient-to-t from-black/60 to-transparent text-white']" :style="{ minHeight: device === 'phone' ? '180px' : '240px' }">
              <p class="text-xl font-bold leading-tight" :style="{ fontFamily: `'${tokens.fontHeading}', serif`, color: s.mediaUrl ? '#fff' : p.text }">{{ s.title || 'Bienvenido' }}</p>
              <p v-if="s.subtitle" class="mt-1 text-sm opacity-80">{{ s.subtitle }}</p>
              <span class="mt-3 inline-block w-fit px-4 py-2 text-xs font-semibold" :style="btn">{{ s.ctaLabel || 'Ver catálogo' }}</span>
            </div>
          </section>

          <section v-else-if="s.type === 'categories'">
            <p class="mb-2 text-sm font-semibold" :style="{ fontFamily: `'${tokens.fontHeading}', serif` }">{{ s.title || 'Categorías' }}</p>
            <div class="flex gap-2 overflow-x-auto">
              <span v-for="(c, i) in ['Todo', 'Novedades', 'Básicos', 'Ofertas']" :key="c" class="whitespace-nowrap px-3 py-1.5 text-xs font-medium" :style="i === 0 ? btn : { borderRadius: '999px', border: `1px solid ${p.border}` }">{{ c }}</span>
            </div>
          </section>

          <section v-else-if="s.type === 'offers'" class="p-4" :style="{ borderRadius: radius, background: p.accent, color: p.onAccent }">
            <p class="text-sm font-semibold">{{ s.title || 'Ofertas' }}</p>
            <p class="text-xs opacity-90">{{ s.subtitle || 'Por tiempo limitado' }}</p>
            <p class="mt-2 font-mono text-lg font-bold tracking-wider">{{ countdown(s.endsAt) }}</p>
          </section>

          <section v-else-if="s.type === 'testimonials' || s.type === 'faq'">
            <p class="mb-2 text-sm font-semibold" :style="{ fontFamily: `'${tokens.fontHeading}', serif` }">{{ s.title || (s.type === 'faq' ? 'Preguntas frecuentes' : 'Lo que dicen nuestros clientes') }}</p>
            <div class="grid gap-2" :class="device === 'desktop' && s.type === 'testimonials' ? 'grid-cols-3' : ''">
              <div v-for="(it, i) in s.items?.length ? s.items : [{ title: s.type === 'faq' ? '¿Hacen domicilios?' : 'Excelente servicio', body: s.type === 'faq' ? 'Sí, en toda la ciudad.' : 'Llegó rapidísimo.', author: 'Laura' }]" :key="i" class="p-3 text-xs" :style="cardStyle">
                <div v-if="s.type === 'testimonials'" class="mb-1 flex gap-0.5" :style="{ color: p.accent }"><Star v-for="n in 5" :key="n" class="h-3 w-3 fill-current" /></div>
                <p class="font-semibold">{{ it.title }}</p>
                <p v-if="it.body" class="mt-0.5" :style="{ color: p.muted }">{{ it.body }}</p>
                <p v-if="it.author && s.type === 'testimonials'" class="mt-1 font-medium" :style="{ color: p.primaryText }">— {{ it.author }}</p>
              </div>
            </div>
          </section>

          <section v-else-if="s.type === 'info'" class="grid gap-2 p-4 text-xs" :style="{ ...cardStyle, background: p.surface }">
            <p class="text-sm font-semibold" :style="{ fontFamily: `'${tokens.fontHeading}', serif` }">{{ s.title || 'Información' }}</p>
            <p class="flex items-center gap-2"><Clock class="h-3.5 w-3.5" :style="{ color: p.primaryText }" /> Lun–Sáb 8:00–18:00</p>
            <p class="flex items-center gap-2"><Truck class="h-3.5 w-3.5" :style="{ color: p.primaryText }" /> Domicilios desde {{ formatCOP(5000) }}</p>
            <p class="flex items-center gap-2"><CreditCard class="h-3.5 w-3.5" :style="{ color: p.primaryText }" /> Nequi, Daviplata, Bre-B, contraentrega</p>
            <p class="flex items-center gap-2"><MapPin class="h-3.5 w-3.5" :style="{ color: p.primaryText }" /> Tu dirección</p>
          </section>

          <!-- Listas de productos (featured, bestsellers, products) según la plantilla -->
          <section v-else>
            <p class="mb-2 text-sm font-semibold" :style="{ fontFamily: `'${tokens.fontHeading}', serif` }">{{ s.title || 'Productos' }}</p>
            <div v-if="tokens.template === 'wholesale'" class="grid gap-1.5">
              <div v-for="x in sample.slice(0, s.type === 'products' ? 6 : 3)" :key="x.id" class="flex items-center gap-2 p-2 text-xs" :style="cardStyle">
                <img v-if="x.thumbUrl" :src="x.thumbUrl" alt="" class="h-9 w-9 object-cover" :style="{ borderRadius: radius }" />
                <span v-else class="h-9 w-9 shrink-0" :style="{ borderRadius: radius, background: p.border }" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-medium">{{ x.name }}</span>
                  <span class="block" :style="{ color: p.primaryText }">{{ formatCOP(x.price) }} · Paca x12</span>
                </span>
                <span class="flex items-center gap-1" :style="{ border: `1px solid ${p.border}`, borderRadius: radius }">
                  <Minus class="m-1 h-3 w-3" /><span class="w-4 text-center">0</span><Plus class="m-1 h-3 w-3" :style="{ color: p.primaryText }" />
                </span>
              </div>
            </div>
            <div v-else-if="tokens.template === 'menu'" class="grid gap-3">
              <div v-for="[cat, list] in byCategory" :key="cat">
                <p class="mb-1 text-xs font-semibold uppercase tracking-wide" :style="{ color: p.primaryText }">{{ cat }}</p>
                <div v-for="x in list" :key="x.id" class="flex items-center gap-3 border-b py-2 text-xs" :style="{ borderColor: p.border }">
                  <span class="min-w-0 flex-1">
                    <span class="block font-medium">{{ x.name }}</span>
                    <span class="block" :style="{ color: p.muted }">Descripción breve del plato</span>
                  </span>
                  <span class="font-semibold">{{ formatCOP(x.price) }}</span>
                  <img v-if="x.thumbUrl" :src="x.thumbUrl" alt="" class="h-12 w-12 object-cover" :style="{ borderRadius: radius }" />
                </div>
              </div>
            </div>
            <div v-else class="grid" :style="{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap }">
              <div v-for="(x, i) in sample.slice(0, s.type === 'products' ? cols * 2 : cols)" :key="x.id" class="relative text-xs" :style="cardStyle">
                <div :class="tokens.template === 'boutique' ? 'aspect-[3/4]' : 'aspect-square'" class="relative" :style="{ background: p.border, borderRadius: tokens.cardStyle === 'minimal' ? radius : '0' }">
                  <img v-if="x.thumbUrl" :src="x.thumbUrl" alt="" class="h-full w-full object-cover" :style="{ borderRadius: tokens.cardStyle === 'minimal' ? radius : '0' }" />
                  <span v-if="i === 0 && s.type !== 'bestsellers'" class="absolute left-2 top-2 px-1.5 py-0.5 text-[10px] font-bold" :style="{ background: p.accent, color: p.onAccent, borderRadius: radius }">-20%</span>
                  <div v-if="tokens.cardStyle === 'full-image'" class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 p-2 text-white">
                    <p class="truncate font-medium">{{ x.name }}</p>
                    <p class="font-semibold">{{ formatCOP(x.price) }}</p>
                  </div>
                </div>
                <div v-if="tokens.cardStyle !== 'full-image'" class="p-2">
                  <p class="truncate font-medium">{{ x.name }}</p>
                  <p class="font-semibold" :style="{ color: p.primaryText }">{{ formatCOP(x.price) }}</p>
                </div>
              </div>
            </div>
          </section>
        </template>
        <p v-if="!visible.length" class="py-10 text-center text-sm" :style="{ color: p.muted }">Activa al menos una sección.</p>
      </div>
      <span v-if="tokens.showWhatsappButton" class="sticky bottom-4 left-full mr-4 flex h-11 w-11 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg" aria-hidden="true">
        <MessageCircle class="h-5 w-5" />
      </span>
    </div>
  </div>
</template>
