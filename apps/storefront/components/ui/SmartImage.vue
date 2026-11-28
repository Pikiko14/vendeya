<script setup lang="ts">
/**
 * Imagen con blur-up (blurDataUrl de fondo → fade-in), dimensiones explícitas (sin CLS),
 * carga diferida y placeholder de marca cuando el producto no tiene foto.
 */
const props = withDefaults(
  defineProps<{
    src?: string | null;
    blur?: string | null;
    alt: string;
    name?: string;
    width?: number | null;
    height?: number | null;
    ratio?: string;
    sizes?: string;
    eager?: boolean;
    fit?: 'cover' | 'contain';
    iconSize?: 'sm' | 'md' | 'lg';
  }>(),
  { src: null, blur: null, name: '', width: null, height: null, ratio: '1/1', sizes: '(max-width: 640px) 50vw, 25vw', eager: false, fit: 'cover', iconSize: 'md' },
);

const loaded = ref(false);
const failed = ref(false);
const img = ref<HTMLImageElement | null>(null);
const blurUrl = computed(() => safeBlur(props.blur));
const showImage = computed(() => !!props.src && !failed.value);
const label = computed(() => initials(props.name || props.alt));
const hue = computed(() => hueFrom(props.name || props.alt));

const wrapperStyle = computed(() => {
  const style: Record<string, string> = { aspectRatio: props.ratio };
  if (showImage.value && blurUrl.value) {
    style.backgroundImage = `url("${blurUrl.value}")`;
    style.backgroundSize = 'cover';
    style.backgroundPosition = 'center';
  } else if (!showImage.value) {
    const angle = 120 + (hue.value % 90);
    style.backgroundImage = `radial-gradient(circle at ${20 + (hue.value % 60)}% 20%, rgb(var(--c-accent) / .28), transparent 55%), linear-gradient(${angle}deg, rgb(var(--c-primary-soft)) 0%, rgb(var(--c-primary) / .22) 100%)`;
  }
  return style;
});

onMounted(() => {
  if (img.value?.complete && img.value.naturalWidth > 0) loaded.value = true;
});
</script>

<template>
  <div class="relative overflow-hidden bg-surface" :style="wrapperStyle">
    <img
      v-if="showImage"
      ref="img"
      :src="src!"
      :alt="alt"
      :width="width ?? undefined"
      :height="height ?? undefined"
      :sizes="sizes"
      :loading="eager ? 'eager' : 'lazy'"
      :fetchpriority="eager ? 'high' : undefined"
      decoding="async"
      class="absolute inset-0 h-full w-full transition-opacity duration-500"
      :class="[loaded ? 'opacity-100' : 'opacity-0', fit === 'cover' ? 'object-cover' : 'object-contain']"
      @load="loaded = true"
      @error="failed = true"
    />
    <div v-else class="absolute inset-0 flex flex-col items-center justify-center text-primary-text" role="img" :aria-label="alt">
      <span
        class="font-heading font-bold leading-none tracking-tight opacity-80"
        :class="iconSize === 'lg' ? 'text-6xl sm:text-7xl' : iconSize === 'sm' ? 'text-lg' : 'text-3xl sm:text-4xl'"
        aria-hidden="true"
      >{{ label }}</span>
      <svg v-if="iconSize !== 'sm'" class="mt-2 h-5 w-5 opacity-40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <path d="M6 7h12l-1 13H7L6 7Z" stroke-linejoin="round" />
        <path d="M9 7a3 3 0 0 1 6 0" stroke-linecap="round" />
      </svg>
    </div>
    <slot />
  </div>
</template>
