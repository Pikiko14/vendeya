<script setup lang="ts">
import { derivePalette, formatCOP, sectionVariant, type Palette, type ThemeTokens } from '@vendeya/shared';
import { ChevronDown, Clock, CreditCard, ImageIcon, MapPin, Menu, MessageCircle, Minus, Plus, Quote, Search, ShoppingBag, Star, Truck } from 'lucide-vue-next';
import { computed } from 'vue';
import { initials } from '@/lib/utils';
import { fontStack, type EditableSection } from './api';
import { BENEFIT_ICON_COMPONENTS, buttonCss, headingCss, paletteFor, RATIO_CLASS } from './look';
import PatternBg from './PatternBg.vue';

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
const phone = computed(() => props.device === 'phone');
const radius = computed(() => `${props.tokens.radius}px`);
const pad = computed(() => ({ compact: '0.75rem', comfortable: '1.1rem', spacious: '1.6rem' })[props.tokens.density]);
const gap = computed(() => ({ compact: '0.5rem', comfortable: '0.75rem', spacious: '1rem' })[props.tokens.density]);
const cols = computed(() => {
  const g = props.tokens.gridColumns;
  if (phone.value) return g === 'auto' ? (props.tokens.template === 'boutique' ? 1 : 2) : Math.min(Number(g), 2);
  return g === 'auto' ? (props.tokens.template === 'boutique' ? 3 : 4) : Number(g);
});
const ratio = computed(() => RATIO_CLASS[props.tokens.imageRatio] || (props.tokens.template === 'boutique' ? 'aspect-[3/4]' : 'aspect-square'));
const head = computed(() => headingCss(props.tokens));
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
const categories = computed(() => {
  const c = [...new Set(sample.value.map((x) => x.category).filter(Boolean))] as string[];
  return (c.length >= 3 ? c : ['Novedades', 'Básicos', 'Ofertas', 'Accesorios']).slice(0, 4);
});
const visible = computed(() => props.sections.filter((s) => s.enabled));

const pal = (s: EditableSection): Palette => paletteFor(p.value, s.background);
const btn = (sp: Palette) => buttonCss(props.tokens, sp);
const card = (sp: Palette) => {
  const base: Record<string, string> = { borderRadius: radius.value, background: sp.surface, color: sp.text, overflow: 'hidden' };
  if (props.tokens.cardStyle === 'shadow') base.boxShadow = dark.value ? '0 2px 10px rgb(0 0 0 / .5)' : '0 2px 10px rgb(15 23 42 / .10)';
  if (props.tokens.cardStyle === 'border') base.border = `1px solid ${sp.border}`;
  if (props.tokens.cardStyle === 'minimal') base.background = 'transparent';
  return base;
};
const v = (s: EditableSection) => sectionVariant(s) as string;
const isList = (s: EditableSection) => ['featured', 'offers', 'bestsellers', 'products'].includes(s.type);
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
/** Las secciones de contenido vacías no se ven en la tienda; aquí se muestran tenues con una nota. */
const isEmpty = (s: EditableSection) => ['gallery', 'brands', 'testimonials'].includes(s.type) && !(s.items ?? []).some((i) => i.title || i.mediaKey || i.mediaUrl);
const headerBg = computed(() => {
  const hs = props.tokens.headerStyle;
  if (hs === 'bold') return { background: p.value.primary, color: p.value.onPrimary };
  if (hs === 'minimal') return { background: p.value.background, color: p.value.text };
  return { background: p.value.surface, color: p.value.text, borderBottom: `1px solid ${p.value.border}` };
});
const heroMin = computed(() => (phone.value ? '200px' : '260px'));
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
      class="relative h-[640px] overflow-y-auto"
      :style="{ background: p.background, color: p.text, fontFamily: fontStack(tokens.fontBody) }"
      role="img"
      :aria-label="`Vista previa de la tienda${tokens.preset ? ` con la plantilla ${tokens.preset}` : ''}`"
    >
      <!-- Anuncios (van sobre el encabezado) -->
      <template v-for="s in visible.filter((x) => x.type === 'announcement')" :key="s.id">
        <div
          class="px-3 py-1.5 text-center text-[11px] font-medium"
          :style="v(s) === 'accent' && !s.background ? { background: p.accent, color: p.onAccent } : { background: pal(s).background, color: pal(s).text }"
        >
          {{ s.title || 'Anuncio' }}
        </div>
      </template>

      <!-- Encabezado -->
      <header class="sticky top-0 z-10 flex items-center gap-2 px-4" :class="tokens.headerStyle === 'minimal' ? 'py-2' : tokens.headerStyle === 'bold' ? 'py-3.5' : 'py-3'" :style="headerBg">
        <Menu v-if="phone || tokens.headerStyle === 'centered'" class="h-4 w-4 shrink-0" />
        <nav v-if="!phone && tokens.headerStyle === 'split'" class="flex gap-3 text-[11px] opacity-80"><span>Inicio</span><span>Catálogo</span><span>Contacto</span></nav>
        <div :class="['centered', 'split'].includes(tokens.headerStyle) ? 'absolute left-1/2 flex -translate-x-1/2 items-center gap-2' : 'flex min-w-0 items-center gap-2'">
          <img v-if="logoUrl" :src="logoUrl" alt="" class="h-8 w-8 object-cover" :style="{ borderRadius: radius }" />
          <span v-else class="flex h-8 w-8 shrink-0 items-center justify-center text-xs font-bold" :style="tokens.headerStyle === 'bold' ? { background: p.onPrimary, color: p.primary, borderRadius: radius } : { background: p.primary, color: p.onPrimary, borderRadius: radius }">{{ initials(storeName) }}</span>
          <span class="truncate font-semibold" :class="tokens.headerStyle === 'bold' ? 'text-base' : 'text-sm'" :style="head">{{ storeName }}</span>
        </div>
        <span class="ml-auto flex items-center gap-3">
          <Search class="h-4 w-4" />
          <span class="relative"><ShoppingBag class="h-4 w-4" /><span class="absolute -right-1.5 -top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full text-[8px] font-bold" :style="{ background: p.accent, color: p.onAccent }">2</span></span>
        </span>
      </header>

      <template v-for="s in visible" :key="s.id">
        <template v-if="s.type !== 'announcement'">
          <!-- ── Portada ── -->
          <section v-if="s.type === 'hero'" :style="{ background: pal(s).background, color: pal(s).text, padding: v(s) === 'image' || v(s) === 'gradient' ? '0' : pad }">
            <!-- Imagen de fondo / degradado -->
            <div
              v-if="v(s) === 'image' || v(s) === 'gradient'"
              class="relative overflow-hidden"
              :style="{ minHeight: heroMin, background: v(s) === 'gradient' ? `linear-gradient(135deg, ${p.primary}, ${p.accent})` : `linear-gradient(160deg, #111827, ${p.primary})`, color: v(s) === 'gradient' ? p.onPrimary : '#fff' }"
            >
              <img v-if="s.mediaUrl" :src="s.mediaUrl" alt="" class="absolute inset-0 h-full w-full object-cover" />
              <div v-if="s.mediaUrl" class="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent" />
              <PatternBg v-else :pattern="tokens.pattern" :opacity="0.15" />
              <div class="relative flex flex-col justify-end p-5" :style="{ minHeight: heroMin, color: s.mediaUrl ? '#fff' : undefined }">
                <p class="text-2xl font-bold leading-tight" :style="head">{{ s.title || 'Bienvenido' }}</p>
                <p v-if="s.subtitle" class="mt-1 text-sm opacity-90">{{ s.subtitle }}</p>
                <span class="mt-3 inline-block w-fit px-4 py-2 text-xs font-semibold" :style="{ ...btn(s.mediaUrl || v(s) === 'image' ? { ...pal(s), primary: '#ffffff', onPrimary: '#111827', primaryText: '#ffffff' } : { ...pal(s), primary: p.onPrimary, onPrimary: p.primary, primaryText: p.onPrimary }) }">{{ s.ctaLabel || 'Ver catálogo' }}</span>
              </div>
            </div>
            <!-- Dividida -->
            <div v-else-if="v(s) === 'split'" class="grid items-center overflow-hidden" :class="phone ? 'gap-3' : 'grid-cols-2 gap-5'">
              <div :class="phone ? 'order-2' : ''">
                <p class="text-2xl font-bold leading-tight" :style="head">{{ s.title || 'Bienvenido' }}</p>
                <p v-if="s.subtitle" class="mt-1 text-sm" :style="{ color: pal(s).muted }">{{ s.subtitle }}</p>
                <span class="mt-3 inline-block w-fit px-4 py-2 text-xs font-semibold" :style="btn(pal(s))">{{ s.ctaLabel || 'Ver catálogo' }}</span>
              </div>
              <div class="relative overflow-hidden" :class="phone ? 'aspect-[16/9]' : 'aspect-[4/3]'" :style="{ borderRadius: radius, background: pal(s).primarySoft, color: pal(s).primaryText }">
                <img v-if="s.mediaUrl" :src="s.mediaUrl" alt="" class="absolute inset-0 h-full w-full object-cover" />
                <PatternBg v-else :pattern="tokens.pattern" :opacity="0.25" />
              </div>
            </div>
            <!-- Minimal, centrada, editorial -->
            <div
              v-else
              class="relative overflow-hidden"
              :class="v(s) === 'minimal' ? 'py-4' : 'px-4 py-10 text-center'"
              :style="v(s) === 'centered' ? { borderRadius: radius, background: s.background ? pal(s).surface : p.primarySoft } : {}"
            >
              <PatternBg v-if="v(s) === 'centered'" :pattern="tokens.pattern" :opacity="0.12" />
              <span v-if="v(s) === 'editorial'" class="mx-auto mb-3 block h-px w-10" :style="{ background: pal(s).text }" />
              <p class="relative font-bold leading-tight" :class="v(s) === 'editorial' ? (phone ? 'text-3xl' : 'text-4xl') : 'text-2xl'" :style="head">{{ s.title || 'Bienvenido' }}</p>
              <p v-if="s.subtitle" class="relative mt-2 text-sm" :style="{ color: pal(s).muted }">{{ s.subtitle }}</p>
              <span class="relative mt-4 inline-block w-fit px-4 py-2 text-xs font-semibold" :style="btn(pal(s))">{{ s.ctaLabel || 'Ver catálogo' }}</span>
              <img v-if="v(s) === 'editorial' && s.mediaUrl" :src="s.mediaUrl" alt="" class="mt-5 aspect-[16/9] w-full object-cover" :style="{ borderRadius: radius }" />
            </div>
          </section>

          <!-- ── Bloques con encabezado ── -->
          <section v-else :class="isEmpty(s) && 'opacity-50'" :style="{ background: pal(s).background, color: pal(s).text, padding: pad }">
            <p v-if="s.title && !['banner', 'whatsapp', 'offers'].includes(s.type)" class="mb-0.5 text-[15px] font-semibold" :style="head">{{ s.title }}</p>
            <p v-if="s.subtitle && !['banner', 'whatsapp', 'offers'].includes(s.type)" class="text-xs" :style="{ color: pal(s).muted }">{{ s.subtitle }}</p>
            <div :class="s.title && !['banner', 'whatsapp', 'offers', 'benefits'].includes(s.type) ? 'mt-2.5' : ''">
              <!-- Categorías -->
              <div v-if="s.type === 'categories'">
                <div v-if="v(s) === 'chips'" class="flex gap-2 scrollbar-none overflow-x-auto">
                  <span v-for="(c, i) in ['Todo', ...categories]" :key="c" class="whitespace-nowrap px-3 py-1.5 text-xs font-medium" :style="i === 0 ? { ...btn(pal(s)), borderRadius: '999px' } : { borderRadius: '999px', border: `1px solid ${pal(s).border}` }">{{ c }}</span>
                </div>
                <div v-else-if="v(s) === 'circles'" class="flex gap-3 scrollbar-none overflow-x-auto">
                  <span v-for="c in categories" :key="c" class="flex w-16 shrink-0 flex-col items-center gap-1 text-center text-[11px]">
                    <span class="h-14 w-14 rounded-full" :style="{ background: pal(s).primarySoft, border: `2px solid ${pal(s).primary}` }" />{{ c }}
                  </span>
                </div>
                <div v-else class="grid gap-2" :class="phone ? 'grid-cols-2' : 'grid-cols-4'">
                  <span
                    v-for="(c, i) in categories"
                    :key="c"
                    class="relative flex items-end overflow-hidden p-2 text-xs font-semibold"
                    :class="v(s) === 'tiles' ? 'aspect-[4/3]' : 'aspect-[5/3]'"
                    :style="v(s) === 'tiles' ? { borderRadius: radius, background: i % 2 ? pal(s).primary : pal(s).accent, color: i % 2 ? pal(s).onPrimary : pal(s).onAccent } : { ...card(pal(s)), background: pal(s).surface }"
                  >
                    <span v-if="v(s) === 'cards'" class="absolute inset-x-0 top-0 h-3/5" :style="{ background: pal(s).primarySoft }" />
                    <span class="relative" :style="v(s) === 'tiles' ? head : {}">{{ c }}</span>
                  </span>
                </div>
              </div>

              <!-- Listas de productos -->
              <div v-else-if="isList(s)">
                <div v-if="s.type === 'offers'" class="mb-3 flex items-center justify-between gap-2 px-3 py-2.5" :style="{ borderRadius: radius, background: s.background ? pal(s).surface : p.accent, color: s.background ? pal(s).text : p.onAccent }">
                  <span>
                    <span class="block text-sm font-semibold" :style="head">{{ s.title || 'Ofertas' }}</span>
                    <span class="block text-[11px] opacity-90">{{ s.subtitle || 'Por tiempo limitado' }}</span>
                  </span>
                  <span class="font-mono text-sm font-bold tracking-wider">{{ countdown(s.endsAt) }}</span>
                </div>
                <div v-if="tokens.template === 'wholesale'" class="grid gap-1.5">
                  <div v-for="x in sample.slice(0, s.type === 'products' ? 6 : 3)" :key="x.id" class="flex items-center gap-2 p-2 text-xs" :style="card(pal(s))">
                    <img v-if="x.thumbUrl" :src="x.thumbUrl" alt="" class="h-9 w-9 object-cover" :style="{ borderRadius: radius }" />
                    <span v-else class="h-9 w-9 shrink-0" :style="{ borderRadius: radius, background: pal(s).border }" />
                    <span class="min-w-0 flex-1">
                      <span class="block truncate font-medium">{{ x.name }}</span>
                      <span class="block" :style="{ color: pal(s).primaryText }">{{ formatCOP(x.price) }} · Paca x12</span>
                    </span>
                    <span class="flex items-center gap-1" :style="{ border: `1px solid ${pal(s).border}`, borderRadius: radius }">
                      <Minus class="m-1 h-3 w-3" /><span class="w-4 text-center">0</span><Plus class="m-1 h-3 w-3" :style="{ color: pal(s).primaryText }" />
                    </span>
                  </div>
                </div>
                <div v-else-if="tokens.template === 'menu'" class="grid gap-3">
                  <div v-for="[cat, list] in byCategory" :key="cat">
                    <p class="mb-1 text-xs font-semibold uppercase tracking-wide" :style="{ color: pal(s).primaryText }">{{ cat }}</p>
                    <div v-for="x in list" :key="x.id" class="flex items-center gap-3 border-b py-2 text-xs" :style="{ borderColor: pal(s).border }">
                      <span class="min-w-0 flex-1">
                        <span class="block font-medium">{{ x.name }}</span>
                        <span class="block" :style="{ color: pal(s).muted }">Descripción breve del plato</span>
                      </span>
                      <span class="font-semibold">{{ formatCOP(x.price) }}</span>
                      <img v-if="x.thumbUrl" :src="x.thumbUrl" alt="" class="h-12 w-12 object-cover" :style="{ borderRadius: radius }" />
                    </div>
                  </div>
                </div>
                <div
                  v-else
                  :class="v(s) === 'carousel' ? 'flex snap-x scrollbar-none overflow-x-auto' : 'grid'"
                  :style="
                    v(s) === 'carousel'
                      ? { gap }
                      : v(s) === 'showcase' && !phone
                        ? { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap }
                        : { gridTemplateColumns: `repeat(${v(s) === 'showcase' ? 2 : cols}, minmax(0, 1fr))`, gap }
                  "
                >
                  <div
                    v-for="(x, i) in sample.slice(0, s.type === 'products' ? cols * 2 : v(s) === 'showcase' ? (phone ? 3 : 5) : v(s) === 'carousel' ? 6 : cols)"
                    :key="x.id + i"
                    class="relative text-xs"
                    :class="[v(s) === 'carousel' && (phone ? 'w-[42%] shrink-0' : 'w-[23%] shrink-0'), v(s) === 'showcase' && i === 0 && (phone ? 'col-span-2' : 'col-span-2 row-span-2')]"
                    :style="card(pal(s))"
                  >
                    <div :class="v(s) === 'showcase' && i === 0 ? 'aspect-[4/3]' : ratio" class="relative" :style="{ background: i % 2 ? pal(s).primarySoft : pal(s).border, borderRadius: tokens.cardStyle === 'minimal' ? radius : '0' }">
                      <img v-if="x.thumbUrl" :src="x.thumbUrl" alt="" class="absolute inset-0 h-full w-full object-cover" :style="{ borderRadius: tokens.cardStyle === 'minimal' ? radius : '0' }" />
                      <span v-if="i === 0 && s.type === 'offers'" class="absolute left-2 top-2 px-1.5 py-0.5 text-[10px] font-bold" :style="{ background: p.accent, color: p.onAccent, borderRadius: radius }">-20%</span>
                      <div v-if="tokens.cardStyle === 'full-image'" class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 p-2 text-white">
                        <p class="truncate font-medium">{{ x.name }}</p>
                        <p class="font-semibold">{{ formatCOP(x.price) }}</p>
                      </div>
                    </div>
                    <div v-if="tokens.cardStyle !== 'full-image'" class="p-2">
                      <p class="truncate font-medium">{{ x.name }}</p>
                      <p class="font-semibold" :style="{ color: pal(s).primaryText }">{{ formatCOP(x.price) }}</p>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Banner promocional -->
              <div v-else-if="s.type === 'banner'">
                <div
                  v-if="v(s) === 'full'"
                  class="relative flex flex-col justify-end overflow-hidden p-5"
                  :style="{ minHeight: phone ? '180px' : '220px', borderRadius: radius, background: `linear-gradient(160deg, ${p.primary}, #111827)`, color: '#fff' }"
                >
                  <img v-if="s.mediaUrl" :src="s.mediaUrl" alt="" class="absolute inset-0 h-full w-full object-cover" />
                  <div class="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                  <p class="relative text-xl font-bold" :style="head">{{ s.title || 'Banner' }}</p>
                  <p v-if="s.subtitle" class="relative mt-1 text-sm opacity-90">{{ s.subtitle }}</p>
                  <span v-if="s.ctaLabel" class="relative mt-3 inline-block w-fit px-4 py-2 text-xs font-semibold" :style="btn({ ...pal(s), primary: '#ffffff', onPrimary: '#111827', primaryText: '#ffffff' })">{{ s.ctaLabel }}</span>
                </div>
                <div v-else-if="v(s) === 'card'" class="mx-auto max-w-md p-5 text-center" :style="{ ...card(pal(s)), background: pal(s).surface }">
                  <img v-if="s.mediaUrl" :src="s.mediaUrl" alt="" class="mb-3 aspect-[16/9] w-full object-cover" :style="{ borderRadius: radius }" />
                  <p class="text-lg font-bold" :style="head">{{ s.title || 'Banner' }}</p>
                  <p v-if="s.subtitle" class="mt-1 text-sm" :style="{ color: pal(s).muted }">{{ s.subtitle }}</p>
                  <span v-if="s.ctaLabel" class="mt-3 inline-block w-fit px-4 py-2 text-xs font-semibold" :style="btn(pal(s))">{{ s.ctaLabel }}</span>
                </div>
                <div v-else class="grid items-center gap-4" :class="!phone && 'grid-cols-2'">
                  <div class="relative aspect-[4/3] overflow-hidden" :class="v(s) === 'reverse' && !phone && 'order-2'" :style="{ borderRadius: radius, background: pal(s).primarySoft, color: pal(s).primaryText }">
                    <img v-if="s.mediaUrl" :src="s.mediaUrl" alt="" class="absolute inset-0 h-full w-full object-cover" />
                    <template v-else><PatternBg :pattern="tokens.pattern === 'none' ? 'dots' : tokens.pattern" :opacity="0.3" /><ImageIcon class="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 opacity-60" /></template>
                  </div>
                  <div>
                    <p class="text-xl font-bold leading-tight" :style="head">{{ s.title || 'Banner' }}</p>
                    <p v-if="s.subtitle" class="mt-1 text-sm" :style="{ color: pal(s).muted }">{{ s.subtitle }}</p>
                    <span v-if="s.ctaLabel" class="mt-3 inline-block w-fit px-4 py-2 text-xs font-semibold" :style="btn(pal(s))">{{ s.ctaLabel }}</span>
                  </div>
                </div>
              </div>

              <!-- Beneficios -->
              <div v-else-if="s.type === 'benefits'" :class="s.title && 'mt-2.5'">
                <div v-if="v(s) === 'strip'" class="flex flex-wrap justify-center gap-x-5 gap-y-2">
                  <span v-for="(it, i) in s.items ?? []" :key="i" class="flex items-center gap-1.5 text-xs font-medium">
                    <component :is="BENEFIT_ICON_COMPONENTS[it.icon ?? 'star']" class="h-4 w-4" :style="{ color: pal(s).primaryText }" />{{ it.title }}
                  </span>
                </div>
                <div v-else class="grid gap-3" :class="phone ? (v(s) === 'cards' ? 'grid-cols-1' : 'grid-cols-1') : 'grid-cols-3'">
                  <div v-for="(it, i) in s.items ?? []" :key="i" class="flex gap-3 text-xs" :class="v(s) === 'cards' ? 'flex-col p-3' : 'items-start'" :style="v(s) === 'cards' ? { ...card(pal(s)), background: pal(s).surface } : {}">
                    <span class="flex h-9 w-9 shrink-0 items-center justify-center" :style="{ borderRadius: tokens.buttonStyle === 'pill' ? '999px' : radius, background: pal(s).primarySoft, color: pal(s).primaryText }">
                      <component :is="BENEFIT_ICON_COMPONENTS[it.icon ?? 'star']" class="h-4 w-4" />
                    </span>
                    <span>
                      <span class="block font-semibold">{{ it.title }}</span>
                      <span v-if="it.body" class="block" :style="{ color: pal(s).muted }">{{ it.body }}</span>
                    </span>
                  </div>
                </div>
              </div>

              <!-- Galería -->
              <div v-else-if="s.type === 'gallery'">
                <template v-if="!isEmpty(s)">
                  <div v-if="v(s) === 'strip'" class="flex gap-2 scrollbar-none overflow-x-auto">
                    <img v-for="(it, i) in s.items" :key="i" :src="it.mediaUrl ?? ''" :alt="it.title" class="h-28 w-28 shrink-0 object-cover" :style="{ borderRadius: radius, background: pal(s).border }" />
                  </div>
                  <div v-else class="grid gap-2" :class="phone ? 'grid-cols-2' : 'grid-cols-4'">
                    <img
                      v-for="(it, i) in s.items"
                      :key="i"
                      :src="it.mediaUrl ?? ''"
                      :alt="it.title"
                      class="h-full w-full object-cover"
                      :class="v(s) === 'mosaic' && i % 5 === 0 ? 'col-span-2 row-span-2 aspect-square' : 'aspect-square'"
                      :style="{ borderRadius: radius, background: pal(s).border }"
                    />
                  </div>
                </template>
                <div v-else class="grid grid-cols-3 gap-2">
                  <span v-for="n in 3" :key="n" class="flex aspect-square items-center justify-center" :style="{ borderRadius: radius, border: `1px dashed ${pal(s).border}` }"><ImageIcon class="h-5 w-5 opacity-50" /></span>
                  <span class="col-span-3 text-center text-[11px]" :style="{ color: pal(s).muted }">Se mostrará cuando subas fotos</span>
                </div>
              </div>

              <!-- Marcas -->
              <div v-else-if="s.type === 'brands'">
                <div v-if="!isEmpty(s)" :class="v(s) === 'grid' ? ['grid gap-2', phone ? 'grid-cols-3' : 'grid-cols-5'] : 'flex flex-wrap items-center justify-center gap-x-6 gap-y-3'">
                  <span
                    v-for="(it, i) in (s.items ?? []).filter((x) => x.title || x.mediaUrl)"
                    :key="i"
                    class="flex items-center justify-center text-sm font-semibold opacity-80"
                    :class="v(s) === 'grid' && 'h-14 p-2'"
                    :style="v(s) === 'grid' ? { ...card(pal(s)), background: pal(s).surface } : head"
                  >
                    <img v-if="it.mediaUrl" :src="it.mediaUrl" :alt="it.title" class="max-h-8 max-w-[96px] object-contain" />
                    <template v-else>{{ it.title }}</template>
                  </span>
                </div>
                <p v-else class="py-3 text-center text-[11px]" :style="{ color: pal(s).muted }">Se mostrará cuando agregues marcas</p>
              </div>

              <!-- Testimonios -->
              <div v-else-if="s.type === 'testimonials'">
                <template v-if="!isEmpty(s)">
                  <div v-if="v(s) === 'quote'" class="px-2 text-center">
                    <Quote class="mx-auto h-6 w-6" :style="{ color: pal(s).primaryText }" />
                    <p class="mt-2 text-sm italic" :style="head">“{{ s.items![0]!.body || s.items![0]!.title }}”</p>
                    <p v-if="s.items![0]!.author" class="mt-2 text-xs font-semibold" :style="{ color: pal(s).primaryText }">— {{ s.items![0]!.author }}</p>
                  </div>
                  <div v-else class="grid gap-2" :class="!phone && (v(s) === 'grid' ? 'grid-cols-3' : 'grid-cols-2')">
                    <div v-for="(it, i) in s.items" :key="i" class="p-3 text-xs" :style="{ ...card(pal(s)), background: pal(s).surface }">
                      <div class="mb-1 flex gap-0.5" :style="{ color: p.accent }"><Star v-for="n in 5" :key="n" class="h-3 w-3 fill-current" /></div>
                      <p class="font-semibold">{{ it.title }}</p>
                      <p v-if="it.body" class="mt-0.5" :style="{ color: pal(s).muted }">{{ it.body }}</p>
                      <p v-if="it.author" class="mt-1 font-medium" :style="{ color: pal(s).primaryText }">— {{ it.author }}</p>
                    </div>
                  </div>
                </template>
                <p v-else class="py-3 text-center text-[11px]" :style="{ color: pal(s).muted }">Se mostrará cuando agregues testimonios de clientes</p>
              </div>

              <!-- WhatsApp -->
              <div v-else-if="s.type === 'whatsapp'" :class="v(s) === 'band' ? 'flex flex-wrap items-center justify-between gap-3' : 'mx-auto max-w-md p-5 text-center'" :style="v(s) === 'card' ? { ...card(pal(s)), background: pal(s).surface } : {}">
                <span :class="v(s) === 'card' && 'block'">
                  <span class="block text-lg font-bold leading-tight" :style="head">{{ s.title || '¿Hablamos?' }}</span>
                  <span v-if="s.subtitle" class="mt-1 block text-sm" :style="{ color: pal(s).muted }">{{ s.subtitle }}</span>
                </span>
                <span class="inline-flex w-fit items-center gap-1.5 px-4 py-2 text-xs font-semibold" :class="v(s) === 'card' && 'mt-3'" :style="btn(pal(s))"><MessageCircle class="h-3.5 w-3.5" /> {{ s.ctaLabel || 'Escríbenos' }}</span>
              </div>

              <!-- Información -->
              <div v-else-if="s.type === 'info'" class="grid gap-2 text-xs" :class="v(s) === 'compact' ? '' : !phone ? 'grid-cols-2' : ''">
                <p
                  v-for="row in [
                    { i: Clock, t: 'Lun–Sáb 8:00–18:00' },
                    { i: Truck, t: `Domicilios desde ${formatCOP(5000)}` },
                    { i: CreditCard, t: 'Nequi, Daviplata, Bre-B, contraentrega' },
                    { i: MapPin, t: 'Tu dirección' },
                  ]"
                  :key="row.t"
                  class="flex items-center gap-2"
                  :class="v(s) === 'cards' && 'p-3'"
                  :style="v(s) === 'cards' ? { ...card(pal(s)), background: pal(s).surface } : {}"
                >
                  <component :is="row.i" class="h-3.5 w-3.5 shrink-0" :style="{ color: pal(s).primaryText }" /> {{ row.t }}
                </p>
              </div>

              <!-- Preguntas frecuentes -->
              <div v-else-if="s.type === 'faq'" class="grid gap-2" :class="v(s) === 'columns' && !phone && 'grid-cols-2'">
                <div
                  v-for="(it, i) in s.items?.length ? s.items : [{ title: '¿Hacen domicilios?', body: 'Sí, en toda la ciudad.' }]"
                  :key="i"
                  class="p-3 text-xs"
                  :style="v(s) === 'accordion' ? { borderBottom: `1px solid ${pal(s).border}` } : { ...card(pal(s)), background: pal(s).surface }"
                >
                  <p class="flex items-center justify-between gap-2 font-semibold">{{ it.title }}<ChevronDown v-if="v(s) === 'accordion'" class="h-3.5 w-3.5 shrink-0" /></p>
                  <p v-if="it.body && (v(s) === 'columns' || i === 0)" class="mt-1" :style="{ color: pal(s).muted }">{{ it.body }}</p>
                </div>
              </div>
            </div>
          </section>
        </template>
      </template>
      <p v-if="!visible.length" class="py-10 text-center text-sm" :style="{ color: p.muted }">Activa al menos una sección.</p>
      <div class="px-4 py-6 text-center text-[10px]" :style="{ color: p.muted, borderTop: `1px solid ${p.border}` }">© {{ storeName }} · Hecho con VendeYa</div>
      <span v-if="tokens.showWhatsappButton" class="sticky bottom-4 left-full mr-4 flex h-11 w-11 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg" aria-hidden="true">
        <MessageCircle class="h-5 w-5" />
      </span>
    </div>
  </div>
</template>
