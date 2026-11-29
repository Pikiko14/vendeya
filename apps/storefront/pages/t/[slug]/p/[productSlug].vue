<script setup lang="ts">
import { money, dateCO } from '~/utils/format';
import { MAX_QTY } from '~/utils/cart';
import { ChevronLeft, ChevronRight, Check, ShoppingBag, Share2, Zap, Truck, ShieldCheck } from 'lucide-vue-next';
import type { ProductDetail, ProductVariant } from '~/types/api';

const route = useRoute();
const slug = useStoreSlug();
const store = useStoreInfo();
const { get } = useApi();
const { to } = useStoreLinks();
const cart = useCart();
const theme = useStoreTheme();
const { push } = useToast();
const gt = useGlobalText();
const productSlug = computed(() => String(route.params.productSlug ?? ''));

const { data: product, error } = await useAsyncData(
  () => `p:${slug.value}:${productSlug.value}`,
  () => get<ProductDetail>(`/public/stores/${slug.value}/products/${productSlug.value}`),
);
if (error.value || !product.value) throw createError({ statusCode: 404, statusMessage: 'Producto no encontrado', fatal: true });
const p = computed(() => product.value!);

// ---------- Variantes ----------
const attrs = computed(() => (Array.isArray(p.value.attributes) ? p.value.attributes.filter((a) => a?.name && Array.isArray(a.values) && a.values.length) : []));
const firstBuyable = p.value.variants.find((v) => v.availability !== 'SOLD_OUT') ?? p.value.variants[0]!;
const selection = ref<Record<string, string>>({ ...(firstBuyable.attributes ?? {}) });
const selectedId = ref(firstBuyable.id);

const matches = (v: ProductVariant, sel: Record<string, string>) => Object.entries(sel).every(([k, val]) => !val || v.attributes?.[k] === val);
const variant = computed<ProductVariant>(() => {
  if (attrs.value.length) return p.value.variants.find((v) => matches(v, selection.value)) ?? p.value.variants.find((v) => v.id === selectedId.value) ?? p.value.variants[0]!;
  return p.value.variants.find((v) => v.id === selectedId.value) ?? p.value.variants[0]!;
});
const exists = (name: string, value: string) => p.value.variants.some((v) => matches(v, { ...selection.value, [name]: value }));
const optionAvailable = (name: string, value: string) => p.value.variants.some((v) => matches(v, { ...selection.value, [name]: value }) && v.availability !== 'SOLD_OUT');
function choose(name: string, value: string) {
  const next = { ...selection.value, [name]: value };
  if (!p.value.variants.some((v) => matches(v, next))) {
    // Combinación inexistente: conservar solo el atributo elegido y tomar la primera variante compatible.
    const v = p.value.variants.find((x) => x.attributes?.[name] === value);
    selection.value = { ...(v?.attributes ?? { [name]: value }) };
  } else selection.value = next;
}

// ---------- Unidades de venta ----------
const units = computed(() => p.value.saleUnits ?? []);
const defaultUnit = computed(() => units.value.find((u) => u.isDefault && u.factor === 1) ?? null);
const extraUnits = computed(() => units.value.filter((u) => u !== defaultUnit.value));
const unitId = ref<string>('');
const unit = computed(() => extraUnits.value.find((u) => u.id === unitId.value) ?? null);
const unitPrice = computed(() => (unit.value ? (unit.value.price ?? variant.value.price * unit.value.factor) : variant.value.price));
const qty = ref(1);

const soldOut = computed(() => variant.value.availability === 'SOLD_OUT');
const added = ref(false);
let addedTimer: ReturnType<typeof setTimeout> | undefined;

function addToCart(goCheckout = false) {
  if (soldOut.value) return;
  const label = `${p.value.name}${variant.value.title && variant.value.title !== 'Única' ? ` (${variant.value.title})` : ''}${unit.value ? ` · ${unit.value.name}` : ''}`;
  const ok = cart.add({ variantId: variant.value.id, saleUnitId: unit.value?.id ?? null, quantity: qty.value }, label);
  if (!ok) {
    push(cart.announcement.value);
    return;
  }
  if (goCheckout) return navigateTo(to('/checkout'));
  added.value = true;
  clearTimeout(addedTimer);
  addedTimer = setTimeout(() => (added.value = false), 1600);
  push(`${label} agregado`, { label: 'Ver carrito', onClick: () => (cart.open.value = true) });
  qty.value = 1;
}
onBeforeUnmount(() => clearTimeout(addedTimer));

// ---------- Galería (scroll-snap = gesto de deslizar nativo) ----------
const gallery = ref<HTMLElement | null>(null);
const current = ref(0);
const images = computed(() => p.value.images ?? []);
function onScroll() {
  const el = gallery.value;
  if (!el) return;
  current.value = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
}
function goTo(i: number) {
  const el = gallery.value;
  if (!el) return;
  const n = (i + images.value.length) % images.value.length;
  el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' });
}

// ---------- Compartir / WhatsApp ----------
const canonical = useCanonical(`/p/${productSlug.value}`);
const waAsk = computed(() => waLink(store.value?.whatsappPhone, `Hola ${store.value?.name}, me interesa "${p.value.name}"${variant.value.title !== 'Única' ? ` (${variant.value.title})` : ''}. ${canonical.value}`));
async function share() {
  const data = { title: p.value.name, text: `${p.value.name} en ${store.value?.name}`, url: canonical.value };
  try {
    if (navigator.share) await navigator.share(data);
    else {
      await navigator.clipboard.writeText(canonical.value);
      push('Enlace copiado');
    }
  } catch {
    /* compartir cancelado */
  }
}

// ---------- SEO ----------
const desc = (p.value.description || `${p.value.name} en ${store.value!.name}. Pide en línea.`).replace(/\s+/g, ' ').slice(0, 160);
const ogImage = p.value.images[0]?.url;
const schemaAvailability: Record<string, string> = {
  AVAILABLE: 'https://schema.org/InStock',
  LAST_UNITS: 'https://schema.org/LimitedAvailability',
  SOLD_OUT: 'https://schema.org/OutOfStock',
  ON_DEMAND: 'https://schema.org/BackOrder',
  PRESALE: 'https://schema.org/PreOrder',
};
useSeoMeta({
  title: p.value.name,
  description: desc,
  ogTitle: `${p.value.name} · ${store.value!.name}`,
  ogDescription: `${money(variant.value.price)} — ${desc}`,
  ogType: 'product' as 'website',
  ogUrl: () => canonical.value,
  ogImage,
  ogImageAlt: p.value.name,
  ogLocale: 'es_CO',
  ogSiteName: store.value!.name,
  twitterCard: ogImage ? 'summary_large_image' : 'summary',
  twitterTitle: p.value.name,
  twitterDescription: desc,
  twitterImage: ogImage,
});
useHead({
  link: [{ rel: 'canonical', href: () => canonical.value }],
  meta: [
    { property: 'product:price:amount', content: String(Math.min(...p.value.variants.map((v) => v.price))) },
    { property: 'product:price:currency', content: 'COP' },
  ],
});
useJsonLd(() => ({
  '@context': 'https://schema.org',
  '@type': 'Product',
  name: p.value.name,
  ...(p.value.description ? { description: p.value.description.slice(0, 1000) } : {}),
  ...(p.value.brand ? { brand: { '@type': 'Brand', name: p.value.brand } } : {}),
  ...(p.value.images.length ? { image: p.value.images.map((i) => i.url).slice(0, 6) } : {}),
  ...(p.value.category ? { category: p.value.category.name } : {}),
  url: canonical.value,
  offers: {
    '@type': 'AggregateOffer',
    priceCurrency: 'COP',
    lowPrice: Math.min(...p.value.variants.map((v) => v.price)),
    highPrice: Math.max(...p.value.variants.map((v) => v.price)),
    offerCount: p.value.variants.length,
    availability: schemaAvailability[p.value.availability] ?? 'https://schema.org/InStock',
    seller: { '@type': 'Organization', name: store.value!.name },
  },
}));
const boutique = computed(() => theme.value.tokens.template === 'boutique');
</script>

<template>
  <article v-if="product && store" class="wrap py-d3">
    <nav aria-label="Ruta de navegación" class="mb-d2 text-sm text-muted">
      <ol class="flex flex-wrap items-center gap-1">
        <li><NuxtLink :to="to('')" class="inline-flex items-center gap-1 hover:text-ink"><ChevronLeft class="h-4 w-4" aria-hidden="true" />Inicio</NuxtLink></li>
        <template v-if="p.category">
          <li aria-hidden="true">/</li>
          <li><NuxtLink :to="to(`/c/${p.category.slug}`)" class="hover:text-ink">{{ p.category.name }}</NuxtLink></li>
        </template>
      </ol>
    </nav>

    <div class="grid gap-d3 lg:grid-cols-2 lg:gap-d6">
      <!-- Galería -->
      <div class="lg:sticky lg:top-20 lg:self-start">
        <div class="relative">
          <div
            v-if="images.length"
            ref="gallery"
            class="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-theme-lg"
            tabindex="0"
            role="region"
            aria-roledescription="carrusel"
            :aria-label="`Fotos de ${p.name}`"
            @scroll.passive="onScroll"
            @keydown.left.prevent="goTo(current - 1)"
            @keydown.right.prevent="goTo(current + 1)"
          >
            <div v-for="(img, i) in images" :key="img.id" class="w-full shrink-0 snap-center" role="group" :aria-label="`Foto ${i + 1} de ${images.length}`">
              <SmartImage
                :src="img.url"
                :blur="img.blurDataUrl"
                :alt="i === 0 ? p.name : `${p.name}, foto ${i + 1}`"
                :name="p.name"
                :width="img.width"
                :height="img.height"
                :ratio="boutique ? '4/5' : '1/1'"
                sizes="(max-width: 1024px) 100vw, 50vw"
                :eager="i === 0"
              />
            </div>
          </div>
          <SmartImage v-else :alt="p.name" :name="p.name" :ratio="boutique ? '4/5' : '1/1'" icon-size="lg" class="rounded-theme-lg" />

          <template v-if="images.length > 1">
            <button type="button" class="absolute left-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-bg/90 shadow-lg sm:flex" aria-label="Foto anterior" @click="goTo(current - 1)">
              <ChevronLeft class="h-5 w-5" aria-hidden="true" />
            </button>
            <button type="button" class="absolute right-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-bg/90 shadow-lg sm:flex" aria-label="Foto siguiente" @click="goTo(current + 1)">
              <ChevronRight class="h-5 w-5" aria-hidden="true" />
            </button>
            <div class="absolute inset-x-0 bottom-3 flex justify-center gap-1.5">
              <button
                v-for="(img, i) in images"
                :key="img.id"
                type="button"
                class="h-2 rounded-full bg-white/90 shadow transition-all"
                :class="i === current ? 'w-6' : 'w-2 opacity-60'"
                :aria-label="`Ver foto ${i + 1}`"
                :aria-current="i === current"
                @click="goTo(i)"
              />
            </div>
          </template>
        </div>
        <div v-if="images.length > 1" class="mt-3 hidden gap-2 lg:flex">
          <button v-for="(img, i) in images.slice(0, 6)" :key="img.id" type="button" class="w-20 overflow-hidden rounded-theme ring-2 transition" :class="i === current ? 'ring-primary' : 'ring-transparent opacity-70 hover:opacity-100'" :aria-label="`Ver foto ${i + 1}`" @click="goTo(i)">
            <SmartImage :src="img.thumbUrl || img.url" :blur="img.blurDataUrl" alt="" :name="p.name" ratio="1/1" sizes="80px" icon-size="sm" />
          </button>
        </div>
      </div>

      <!-- Información y compra -->
      <div class="flex flex-col gap-d2">
        <div>
          <p v-if="p.brand" class="text-xs font-semibold uppercase tracking-[.16em] text-muted">{{ p.brand }}</p>
          <h1 class="mt-1 font-bold leading-tight" :class="boutique ? 'text-4xl sm:text-5xl' : 'text-3xl sm:text-4xl'">{{ p.name }}</h1>
          <div class="mt-3 flex flex-wrap items-center gap-3">
            <PriceTag :price="unitPrice" :compare-at="unit ? null : variant.compareAtPrice" size="lg" />
            <AvailabilityBadge :value="variant.availability" :on-demand-days="p.onDemandDays" />
          </div>
          <p v-if="variant.saleEndsAt && variant.compareAtPrice" class="mt-2 inline-flex rounded-full bg-accent px-3 py-1.5 text-sm text-on-accent">
            <CountdownTimer :ends-at="variant.saleEndsAt" prefix="La oferta termina en" />
          </p>
          <p v-if="p.availability === 'PRESALE' && p.presaleUntil" class="mt-2 text-sm text-muted">Preventa abierta hasta el {{ dateCO(p.presaleUntil) }}.</p>
          <p class="mt-1 text-xs text-muted">IVA incluido.</p>
        </div>

        <!-- Atributos -->
        <fieldset v-for="a in attrs" :key="a.name">
          <legend class="label">{{ a.name }}: <span class="font-normal text-muted">{{ selection[a.name] || 'Elige una opción' }}</span></legend>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="v in a.values"
              :key="v"
              v-show="exists(a.name, v)"
              type="button"
              class="chip min-w-[48px] justify-center"
              :class="!optionAvailable(a.name, v) && 'text-muted line-through decoration-1'"
              :aria-pressed="selection[a.name] === v"
              :aria-label="`${a.name} ${v}${optionAvailable(a.name, v) ? '' : ', agotado'}`"
              @click="choose(a.name, v)"
            >{{ v }}</button>
          </div>
        </fieldset>
        <fieldset v-if="!attrs.length && p.variants.length > 1">
          <legend class="label">Opción</legend>
          <div class="flex flex-wrap gap-2">
            <button v-for="v in p.variants" :key="v.id" type="button" class="chip" :class="v.availability === 'SOLD_OUT' && 'text-muted line-through'" :aria-pressed="selectedId === v.id" @click="selectedId = v.id">{{ v.title }}</button>
          </div>
        </fieldset>

        <!-- Unidades de venta (mayorista) -->
        <fieldset v-if="extraUnits.length">
          <legend class="label">¿Cómo lo quieres?</legend>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <label class="cursor-pointer rounded-theme border-2 p-3 transition has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary" :class="!unitId ? 'border-primary' : 'border-line'">
              <input v-model="unitId" type="radio" value="" class="sr-only" name="unit" />
              <span class="block font-semibold">{{ defaultUnit?.name || 'Unidad' }}</span>
              <span class="block text-sm tabular-nums text-muted">{{ money(variant.price) }}</span>
            </label>
            <label v-for="u in extraUnits" :key="u.id" class="cursor-pointer rounded-theme border-2 p-3 transition has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary" :class="unitId === u.id ? 'border-primary' : 'border-line'">
              <input v-model="unitId" type="radio" :value="u.id" class="sr-only" name="unit" />
              <span class="block font-semibold">{{ u.name }}</span>
              <span class="block text-sm tabular-nums text-muted">{{ money(u.price ?? variant.price * u.factor) }}</span>
              <span v-if="u.price && u.factor > 1" class="block text-xs font-medium text-primary-text">{{ money(Math.round(u.price / u.factor)) }} c/u</span>
            </label>
          </div>
        </fieldset>

        <!-- Comprar -->
        <div v-if="!soldOut" class="flex flex-col gap-3">
          <div class="flex items-center gap-3">
            <QtyStepper v-model="qty" :max="MAX_QTY" />
            <button type="button" class="btn-primary relative flex-1 overflow-hidden text-base" :class="added && 'animate-pop'" @click="addToCart()">
              <Transition mode="out-in" enter-active-class="transition duration-150" enter-from-class="opacity-0 translate-y-2" leave-active-class="transition duration-100" leave-to-class="opacity-0 -translate-y-2">
                <span v-if="added" key="ok" class="inline-flex items-center gap-2"><Check class="h-5 w-5" aria-hidden="true" /> ¡Agregado!</span>
                <span v-else key="add" class="inline-flex items-center gap-2"><ShoppingBag class="h-5 w-5" aria-hidden="true" /> {{ gt('addToCart') }} · {{ money(unitPrice * qty) }}</span>
              </Transition>
            </button>
          </div>
          <button type="button" class="btn-outline w-full" @click="addToCart(true)"><Zap class="h-4 w-4" aria-hidden="true" /> Comprar ahora</button>
        </div>
        <WaitlistForm v-else-if="p.waitlist" :product-id="p.id" :variant-id="variant.id" :store-name="store.name" />
        <p v-else class="rounded-theme bg-surface p-3 text-sm text-muted">Esta opción está agotada. Escríbenos por WhatsApp para saber cuándo vuelve.</p>

        <div class="flex flex-wrap gap-2">
          <a v-if="waAsk" :href="waAsk" target="_blank" rel="noopener noreferrer" class="btn-ghost !px-3 text-sm">
            <svg viewBox="0 0 32 32" class="h-4 w-4" fill="#128c4b" aria-hidden="true"><circle cx="16" cy="16" r="13" /></svg>
            Preguntar por WhatsApp
          </a>
          <button type="button" class="btn-ghost !px-3 text-sm" @click="share"><Share2 class="h-4 w-4" aria-hidden="true" /> Compartir</button>
        </div>

        <ul class="grid gap-2 rounded-theme-lg bg-surface p-d2 text-sm">
          <li v-if="store.zones.length" class="flex items-center gap-2"><Truck class="h-4 w-4 text-primary-text" aria-hidden="true" /> Domicilios desde {{ money(Math.min(...store.zones.map((z) => z.cost))) }} o recoge en tienda</li>
          <li class="flex items-center gap-2"><ShieldCheck class="h-4 w-4 text-primary-text" aria-hidden="true" /> Pagas con {{ store.paymentMethods.map((m) => m.label).join(', ') || 'los medios de la tienda' }}</li>
        </ul>

        <section v-if="p.description" aria-labelledby="desc-title">
          <h2 id="desc-title" class="mb-2 text-lg font-bold">Descripción</h2>
          <p class="whitespace-pre-line leading-relaxed text-muted">{{ p.description }}</p>
        </section>
      </div>
    </div>
  </article>
</template>
