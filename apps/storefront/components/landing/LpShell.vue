<script setup lang="ts">
import { Moon, Sun } from 'lucide-vue-next';
import { LANDING_TOPICS } from '~/utils/landing-topics';

/** Marco de la página promocional y las páginas legales: encabezado, contenido y pie. */

const links = useLandingLinks();
const { toggle } = useLandingTheme();
const scrolled = ref(false);
const year = new Date().getFullYear();
const anchor = (id: string) => `/#${id}`;

let io: IntersectionObserver | null = null;
let onScroll: (() => void) | null = null;
onMounted(() => {
  onScroll = () => (scrolled.value = window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  // Respaldo de la aparición al hacer scroll (navegadores sin animation-timeline).
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || typeof IntersectionObserver === 'undefined' || CSS.supports?.('animation-timeline: view()')) return;
  const vh = window.innerHeight;
  const els = [...document.querySelectorAll<HTMLElement>('.lp-reveal')];
  io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        io?.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.top < vh && r.bottom > 0) el.classList.add('is-in');
    else io.observe(el);
  }
  document.documentElement.classList.add('lp-io');
});
onBeforeUnmount(() => {
  if (onScroll) window.removeEventListener('scroll', onScroll);
  io?.disconnect();
  document.documentElement.classList.remove('lp-io');
});
</script>

<template>
  <div class="lp">
    <a href="#contenido" class="lp-skip">Saltar al contenido</a>
    <header class="lp-header" :class="{ 'is-scrolled': scrolled }">
      <div class="lp-wrap lp-header-in">
        <NuxtLink to="/" class="lp-logo" aria-label="VendeYa, inicio">
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <defs>
              <linearGradient id="lp-logo-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5" /><stop offset="1" stop-color="#7c3aed" /></linearGradient>
            </defs>
            <rect width="64" height="64" rx="16" fill="url(#lp-logo-g)" />
            <path d="M18 22l14 22 14-22" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          VendeYa
        </NuxtLink>
        <nav class="lp-nav" aria-label="Secciones">
          <a :href="anchor('funciones')">Funciones</a>
          <a :href="anchor('soluciones')">Soluciones</a>
          <a :href="anchor('precios')">Precios</a>
          <a :href="anchor('preguntas')">Preguntas</a>
        </nav>
        <div class="lp-header-actions">
          <button type="button" class="lp-icon-btn" aria-label="Cambiar entre modo claro y oscuro" @click="toggle">
            <Moon class="lp-moon" aria-hidden="true" />
            <Sun class="lp-sun" aria-hidden="true" />
          </button>
          <a :href="links.login" class="lp-login">Ingresar</a>
          <a :href="links.register" class="lp-btn lp-btn-primary lp-btn-sm">Crear mi tienda</a>
        </div>
      </div>
    </header>

    <main id="contenido" tabindex="-1">
      <slot />
    </main>

    <footer class="lp-footer">
      <div class="lp-wrap">
        <div class="lp-footer-in">
          <div>
            <NuxtLink to="/" class="lp-logo" aria-label="VendeYa, inicio">
              <svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#4f46e5" /><path d="M18 22l14 22 14-22" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" /></svg>
              VendeYa
            </NuxtLink>
            <p class="lp-text" style="margin-top: 14px; max-width: 320px">Catálogo, WhatsApp, punto de venta, inventario, facturación y contabilidad para comercios de Colombia.</p>
          </div>
          <div>
            <h2>Producto</h2>
            <ul>
              <li><a :href="anchor('funciones')">Funciones</a></li>
              <li><a :href="anchor('precios')">Precios</a></li>
              <li><a :href="anchor('preguntas')">Preguntas frecuentes</a></li>
            </ul>
          </div>
          <div>
            <h2>Soluciones</h2>
            <ul>
              <li v-for="t in LANDING_TOPICS" :key="t.slug"><NuxtLink :to="`/${t.slug}`">{{ t.linkText }}</NuxtLink></li>
            </ul>
          </div>
          <div>
            <h2>Cuenta</h2>
            <ul>
              <li><a :href="links.register">Crear mi tienda</a></li>
              <li><a :href="links.login">Ingresar</a></li>
            </ul>
          </div>
          <div>
            <h2>Legal y contacto</h2>
            <ul>
              <li><NuxtLink to="/terminos">Términos y condiciones</NuxtLink></li>
              <li><NuxtLink to="/privacidad">Política de datos (Ley 1581)</NuxtLink></li>
              <li><a :href="`mailto:${links.email}`">{{ links.email }}</a></li>
              <li v-if="links.whatsapp"><a :href="links.whatsapp" target="_blank" rel="noopener noreferrer">WhatsApp {{ links.whatsappLabel }}</a></li>
            </ul>
          </div>
        </div>
        <div class="lp-footer-bottom">
          <span>© {{ year }} VendeYa. Hecho en Colombia.</span>
          <span>Precios en pesos colombianos (COP).</span>
        </div>
      </div>
    </footer>
  </div>
</template>

<style src="~/assets/css/landing.css"></style>
