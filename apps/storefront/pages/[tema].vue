<script setup lang="ts">
import { Check, ChevronRight, Plus } from 'lucide-vue-next';
import { LANDING_TOPICS, findTopic, type LandingTopic } from '~/utils/landing-topics';

/**
 * Páginas de soluciones del sitio principal (catálogo digital, vender por internet, POS, contabilidad,
 * emprendedores). Solo existen en el host principal: en dominios de tiendas app/router.options.ts
 * reemplaza las rutas. Una ruta que no es una solución conocida responde 404.
 */
definePageMeta({
  validate: (route) => typeof route.params.tema === 'string' && LANDING_TOPICS.some((t) => t.slug === route.params.tema),
});

const route = useRoute();
const topic = computed(() => findTopic(String(route.params.tema)) as LandingTopic);
const links = useLandingLinks();
const siteUrl = String(useRuntimeConfig().public.siteUrl || '').replace(/\/$/, '');
const url = computed(() => `${siteUrl}/${topic.value.slug}`);
const related = computed(() => topic.value.related.map((s) => findTopic(s)).filter((t): t is LandingTopic => !!t));
const isPhone = (shot: { w?: number }) => (shot.w ?? 2880) < 1200;

useSeoMeta({
  title: () => topic.value.metaTitle,
  description: () => topic.value.metaDescription,
  robots: 'index, follow, max-image-preview:large',
  ogType: 'website',
  ogSiteName: 'VendeYa',
  ogLocale: 'es_CO',
  ogTitle: () => topic.value.metaTitle,
  ogDescription: () => topic.value.metaDescription,
  ogUrl: () => url.value,
  ogImage: `${siteUrl}/landing/og.jpg`,
  ogImageWidth: 1200,
  ogImageHeight: 630,
  twitterCard: 'summary_large_image',
  twitterTitle: () => topic.value.metaTitle,
  twitterDescription: () => topic.value.metaDescription,
  twitterImage: `${siteUrl}/landing/og.jpg`,
});
useHead(() => ({
  link: [{ rel: 'canonical', href: url.value }],
  script: [
    {
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebPage',
            '@id': `${url.value}#pagina`,
            url: url.value,
            name: topic.value.metaTitle,
            description: topic.value.metaDescription,
            inLanguage: 'es-CO',
            dateModified: topic.value.updated,
            isPartOf: { '@id': `${siteUrl}/#sitio` },
            about: { '@id': `${siteUrl}/#app` },
            primaryImageOfPage: `${siteUrl}/landing/${topic.value.hero.name}-960.webp`,
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'VendeYa', item: `${siteUrl}/` },
              { '@type': 'ListItem', position: 2, name: topic.value.eyebrow, item: url.value },
            ],
          },
          {
            '@type': 'FAQPage',
            mainEntity: topic.value.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
          },
        ],
      }).replace(/</g, '\\u003c'),
    },
  ],
}));
</script>

<template>
  <LpShell>
    <section class="lp-hero" aria-labelledby="lp-title">
      <div class="lp-hero-bg" aria-hidden="true"><div class="lp-grid-bg" /></div>
      <div class="lp-wrap lp-hero-in">
        <div class="lp-intro">
          <nav class="lp-crumbs" aria-label="Ruta de navegación">
            <NuxtLink to="/">VendeYa</NuxtLink>
            <ChevronRight aria-hidden="true" />
            <span aria-current="page">{{ topic.eyebrow }}</span>
          </nav>
          <h1 id="lp-title" class="lp-h1 lp-h1-topic">{{ topic.h1 }}</h1>
          <p class="lp-lead">{{ topic.lead }}</p>
          <div class="lp-cta-row">
            <a :href="links.register" class="lp-btn lp-btn-primary">Crear mi tienda gratis</a>
            <NuxtLink to="/#precios" class="lp-btn lp-btn-ghost">Ver planes y precios</NuxtLink>
          </div>
        </div>
        <div class="lp-stage">
          <div v-if="isPhone(topic.hero)" class="lp-shot-phone">
            <div class="lp-phone-solo">
              <LpPicture :name="topic.hero.name" :widths="[300, 600]" :width="topic.hero.w ?? 780" :height="topic.hero.h ?? 1600" sizes="260px" :alt="topic.hero.alt" eager />
            </div>
          </div>
          <div v-else class="lp-browser">
            <div class="lp-browser-bar" aria-hidden="true"><i /><i /><i /><span>{{ links.panelHost || 'tu panel' }}</span></div>
            <LpPicture :name="topic.hero.name" :widths="[640, 960, 1440]" :width="topic.hero.w ?? 2880" :height="topic.hero.h ?? 1800" sizes="(min-width: 1200px) 620px, (min-width: 1024px) 50vw, 92vw" :alt="topic.hero.alt" eager />
          </div>
        </div>
      </div>
    </section>

    <section class="lp-section lp-section-alt" aria-label="En detalle">
      <div class="lp-wrap lp-topic">
        <article v-for="s in topic.sections" :key="s.h2" class="lp-topic-block" :class="{ 'has-shot': s.shot }">
          <div class="lp-topic-copy">
            <h2 class="lp-h2">{{ s.h2 }}</h2>
            <p v-for="p in s.paragraphs" :key="p" class="lp-lead">{{ p }}</p>
            <ul v-if="s.bullets" class="lp-bullets">
              <li v-for="b in s.bullets" :key="b"><Check aria-hidden="true" /><span>{{ b }}</span></li>
            </ul>
          </div>
          <div v-if="s.shot" class="lp-shot">
            <div v-if="isPhone(s.shot)" class="lp-shot-phone">
              <div class="lp-phone-solo">
                <LpPicture :name="s.shot.name" :widths="[300, 600]" :width="s.shot.w ?? 780" :height="s.shot.h ?? 1600" sizes="260px" :alt="s.shot.alt" />
              </div>
            </div>
            <div v-else class="lp-browser">
              <div class="lp-browser-bar" aria-hidden="true"><i /><i /><i /><span>{{ links.panelHost || 'tu panel' }}</span></div>
              <LpPicture :name="s.shot.name" :widths="[640, 960, 1440]" :width="s.shot.w ?? 2880" :height="s.shot.h ?? 1800" sizes="(min-width: 1024px) 560px, 92vw" :alt="s.shot.alt" />
            </div>
          </div>
        </article>
      </div>
    </section>

    <section class="lp-section" aria-labelledby="lp-how">
      <div class="lp-wrap">
        <div class="lp-head">
          <p class="lp-eyebrow">Cómo empezar</p>
          <h2 id="lp-how" class="lp-h2">Empiezas en tres pasos</h2>
        </div>
        <ol class="lp-steps">
          <li v-for="(s, i) in topic.steps" :key="s.title" class="lp-step">
            <span class="lp-step-n" aria-hidden="true">{{ i + 1 }}</span>
            <h3 class="lp-h3"><span class="sr-only">Paso {{ i + 1 }}: </span>{{ s.title }}</h3>
            <p class="lp-text">{{ s.text }}</p>
          </li>
        </ol>
      </div>
    </section>

    <section class="lp-section lp-section-alt" aria-labelledby="lp-faq">
      <div class="lp-wrap">
        <div class="lp-head">
          <p class="lp-eyebrow">Preguntas frecuentes</p>
          <h2 id="lp-faq" class="lp-h2">Lo que más nos preguntan</h2>
        </div>
        <div class="lp-faq">
          <details v-for="f in topic.faqs" :key="f.q">
            <summary>{{ f.q }}<Plus aria-hidden="true" /></summary>
            <p class="lp-faq-a">{{ f.a }}</p>
          </details>
        </div>
      </div>
    </section>

    <section class="lp-section" aria-labelledby="lp-related">
      <div class="lp-wrap">
        <div class="lp-head">
          <p class="lp-eyebrow">Todo en un solo lugar</p>
          <h2 id="lp-related" class="lp-h2">También te puede servir</h2>
        </div>
        <div class="lp-cards">
          <NuxtLink v-for="r in related" :key="r.slug" :to="`/${r.slug}`" class="lp-card lp-card-link">
            <h3 class="lp-h3">{{ r.linkText }}</h3>
            <p class="lp-text">{{ r.teaser }}</p>
            <span class="lp-more">Ver más <ChevronRight aria-hidden="true" /></span>
          </NuxtLink>
        </div>
      </div>
    </section>

    <section class="lp-section" aria-labelledby="lp-final" style="padding: 0">
      <div class="lp-wrap">
        <div class="lp-final">
          <h2 id="lp-final" class="lp-h2">Tu negocio puede estar vendiendo hoy</h2>
          <p>Créalo gratis en minutos. Sin tarjeta de crédito y sin saber de tecnología.</p>
          <div class="lp-cta-row">
            <a :href="links.register" class="lp-btn lp-btn-primary">Crear mi tienda gratis</a>
            <a v-if="links.whatsapp" :href="links.whatsapp" target="_blank" rel="noopener noreferrer" class="lp-btn lp-btn-ghost">Escríbenos por WhatsApp</a>
          </div>
        </div>
      </div>
    </section>
  </LpShell>
</template>
