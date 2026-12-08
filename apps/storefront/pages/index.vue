<script setup lang="ts">
import {
  BarChart3,
  Boxes,
  Check,
  ChevronRight,
  CircleCheck,
  DatabaseBackup,
  FileCheck2,
  KeyRound,
  Lock,
  MessageCircle,
  Plus,
  Receipt,
  Rocket,
  Scale,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  Truck,
  Upload,
  UserCog,
  UtensilsCrossed,
  WifiOff,
} from 'lucide-vue-next';
import type { LandingData } from '~/utils/landing';
import { cop } from '~/utils/landing';
import { LANDING_TOPICS } from '~/utils/landing-topics';

/**
 * Página promocional en la raíz del dominio público (solo en el host principal: en dominios propios y
 * subdominios de tiendas, app/router.options.ts reemplaza las rutas por las de la tienda).
 * Todo lo que se afirma aquí es algo que el producto hace hoy; nada de testimonios ni cifras inventadas.
 */
const links = useLandingLinks();
const config = useRuntimeConfig().public;
const { data } = await useAsyncData<LandingData>('landing', () => (import.meta.server ? useRequestFetch()('/_lp/data') : $fetch('/_lp/data')) as Promise<LandingData>, {
  default: () => ({ plans: [], demoStore: null }),
});
const plans = computed(() => data.value?.plans ?? []);
const accountingPlan = computed(() => plans.value.find((p) => p.features.includes('accounting'))?.name ?? null);
const free = computed(() => plans.value.find((p) => p.priceMonthly <= 0));
const demoUrl = computed(() => (data.value?.demoStore ? `${links.siteOrigin}/t/${data.value.demoStore}` : null));

const siteUrl = String(config.siteUrl || '').replace(/\/$/, '');
const title = 'VendeYa: catálogo digital, POS y contabilidad para vender por internet';
const description =
  'Catálogo digital gratis, pedidos por WhatsApp, sistema POS que funciona sin internet, inventario, factura DIAN y contabilidad automática. Para emprendedores y comercios de Colombia.';
useSeoMeta({
  title,
  description,
  robots: 'index, follow, max-image-preview:large',
  ogType: 'website',
  ogSiteName: 'VendeYa',
  ogLocale: 'es_CO',
  ogTitle: title,
  ogDescription: description,
  ogUrl: `${siteUrl}/`,
  ogImage: `${siteUrl}/landing/og.jpg`,
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageAlt: 'VendeYa: vende por WhatsApp, catálogo y caja en un solo lugar',
  twitterCard: 'summary_large_image',
  twitterTitle: title,
  twitterDescription: description,
  twitterImage: `${siteUrl}/landing/og.jpg`,
  themeColor: '#4f46e5',
});

const benefits = [
  { icon: Store, title: 'Catálogo con tu marca', text: 'Una tienda en línea bonita, con tus colores, logo y fotos. Tus clientes piden desde el celular.' },
  { icon: MessageCircle, title: 'Ventas por WhatsApp', text: 'Los pedidos llegan a tu WhatsApp y un asistente responde las preguntas de siempre por ti.' },
  { icon: Boxes, title: 'Inventario y caja', text: 'Sabes cuánto te queda en cada sede. La caja vende aunque se caiga el internet.' },
  { icon: FileCheck2, title: 'Factura DIAN y contabilidad', text: 'Factura electrónica desde el mismo lugar y una contabilidad que se hace sola.' },
];

const steps = [
  { icon: Rocket, title: 'Crea tu tienda', text: 'Te registras con tu correo, eliges una plantilla y en pocos minutos tu catálogo está en línea.' },
  { icon: Upload, title: 'Sube tus productos', text: 'Uno a uno con su foto, o todos de una vez desde un archivo de Excel. Precios, tallas y colores incluidos.' },
  { icon: Share2, title: 'Comparte y vende', text: 'Pega tu enlace en WhatsApp, Instagram o Facebook. Los pedidos te llegan ordenados y listos para despachar.' },
];

const modules = [
  {
    id: 'catalogo',
    eyebrow: 'Catálogo y diseño',
    title: 'Una tienda que se ve profesional, sin saber de diseño',
    lead: 'Elige una plantilla y cámbiala a tu gusto: colores, letras, banners y secciones. Ves los cambios al instante antes de publicarlos.',
    bullets: ['Más de 60 plantillas: moda, restaurantes, belleza, mercado, tecnología y más', 'Banners, categorías con imagen y productos destacados', 'Tu propio enlace o tu dominio (tutienda.com) en los planes que lo incluyen'],
    shot: { name: 'design', alt: 'Editor visual de la tienda en el panel de VendeYa, con la vista previa del catálogo en celular' },
  },
  {
    id: 'whatsapp',
    eyebrow: 'WhatsApp y Chat Center',
    title: 'Todos tus chats en un solo lugar, con ayuda de un asistente',
    lead: 'Conecta tu número y atiende desde el panel. El asistente responde horarios, domicilios y precios, y te pasa el chat cuando el cliente pide hablar con una persona.',
    bullets: ['Varias personas atendiendo el mismo número (según el plan)', 'Etiquetas, respuestas rápidas y notas internas', 'Creas el pedido desde la conversación'],
    shot: { name: 'chat', alt: 'Chat Center de VendeYa con la lista de conversaciones de WhatsApp y un chat abierto' },
  },
  {
    id: 'pos',
    eyebrow: 'Punto de venta',
    title: 'Una caja rápida que no se detiene si se va el internet',
    lead: 'Vende en el mostrador desde el computador o la tableta. Si se cae la conexión sigues vendiendo, y todo se sincroniza solo cuando vuelve.',
    bullets: ['Lector de código de barras, pago mixto y cálculo del cambio', 'Apertura, arqueo y cierre de caja con faltantes y sobrantes', 'Efectivo, datáfono, Nequi y Bre-B'],
    shot: { name: 'opspos', alt: 'Pantalla de venta del punto de venta de VendeYa con productos y el carrito de la venta', w: 2560, h: 1600 },
  },
  {
    id: 'inventario',
    eyebrow: 'Inventario multisede',
    title: 'Sabes qué tienes, dónde y cuánto te costó',
    lead: 'El inventario se descuenta solo con cada venta, en línea o en la caja. Te avisamos cuando algo se está acabando.',
    bullets: ['Existencias por sede, entradas, ajustes y kardex', 'Traslados entre sedes y conteos (según el plan)', 'Alertas de stock bajo'],
    shot: { name: 'inventory', alt: 'Existencias por producto y sede en el inventario de VendeYa' },
  },
  {
    id: 'facturacion',
    eyebrow: 'Facturación DIAN y contabilidad',
    title: 'Factura electrónica y una contabilidad que se hace sola',
    lead: 'Emite facturas y documentos POS electrónicos. Cada venta, compra y cierre de caja se convierte en su movimiento contable, sin que tengas que saber de contabilidad.',
    bullets: ['Resumen del mes: cuánto vendiste, cuánto te costó y cuánto ganaste', 'Plan de cuentas colombiano listo, con nombres sencillos', 'Reportes en Excel para tu contador'],
    shot: { name: 'accounting', alt: 'Resumen contable del mes en VendeYa: ventas, costos, ganancia y dinero en caja y bancos' },
  },
  {
    id: 'campanas',
    eyebrow: 'Campañas',
    title: 'Vuelve a venderle a quien ya te compró',
    lead: 'Envía promociones por WhatsApp a tus clientes según lo que compraron o dónde viven, y mira cuántos las leyeron.',
    bullets: ['Segmentos por compras, etiquetas y zona', 'Solo a quienes aceptaron recibir promociones', 'Resultados de cada campaña'],
    shot: { name: 'campaigns', alt: 'Listado de campañas de WhatsApp en VendeYa' },
  },
];

const audiences = [
  { icon: ShoppingBag, title: 'Tiendas y boutiques', items: ['Catálogo con tallas y colores', 'Caja en el local y ventas en línea con el mismo inventario', 'Factura electrónica al momento'] },
  { icon: UtensilsCrossed, title: 'Restaurantes y comidas', items: ['Menú en línea para pedir a domicilio', 'Zonas de entrega con su costo', 'Pedidos ordenados por WhatsApp'] },
  { icon: Smartphone, title: 'Emprendedores de redes', items: ['Un enlace para tu biografía de Instagram', 'Respuestas automáticas a las preguntas de siempre', 'Empiezas gratis desde el celular'] },
  { icon: Truck, title: 'Distribuidores y mayoristas', items: ['Listas de precios por tipo de cliente', 'Preventa en ruta sin internet', 'Varias sedes, bodegas y vendedores'] },
];

const trust = [
  { icon: Lock, title: 'Datos protegidos', text: 'Conexión segura (HTTPS) y la información sensible, como las llaves de pago y los documentos de identidad, se guarda cifrada.' },
  { icon: KeyRound, title: 'Acceso seguro', text: 'Contraseñas guardadas con algoritmos modernos y verificación en dos pasos para tu cuenta.' },
  { icon: UserCog, title: 'Cada quien lo suyo', text: 'Roles para cajeros, vendedores, bodega y contador: cada persona ve solo lo que le corresponde.' },
  { icon: Scale, title: 'Ley 1581 de 2012', text: 'Tus clientes autorizan el tratamiento de sus datos al pedir, y las promociones solo llegan a quien las aceptó.' },
  { icon: DatabaseBackup, title: 'Copias de seguridad', text: 'Respaldos automáticos y cifrados de la información.' },
  { icon: Receipt, title: 'Pagos como en Colombia', text: 'Nequi, Bre-B, Daviplata, transferencia, contraentrega y pagos en línea con Wompi.' },
];

const faqs = computed(() => [
  {
    q: '¿Necesito saber de tecnología?',
    a: 'No. Creas tu tienda con una plantilla, subes tus productos y compartes el enlace. Todo está en español sencillo y con ayudas en cada pantalla.',
  },
  {
    q: '¿Cuánto cuesta empezar?',
    a: free.value
      ? `Nada. El plan ${free.value.name} no tiene costo${free.value.maxSkus ? ` e incluye hasta ${free.value.maxSkus} productos` : ''}. Cuando necesites más, cambias de plan desde tu panel.`
      : 'Puedes crear tu tienda gratis y cambiar de plan desde tu panel cuando lo necesites.',
  },
  {
    q: '¿Puedo usar mi número de WhatsApp?',
    a: 'Sí. Según el plan, conectas tu número escaneando un código QR o con la API oficial de WhatsApp de Meta. Así atiendes desde el panel, con tu equipo y con el asistente.',
  },
  {
    q: '¿La caja funciona sin internet?',
    a: 'Sí. El punto de venta guarda el catálogo y los precios en el equipo. Si se cae la conexión sigues vendiendo, y las ventas se sincronizan solas, sin duplicarse, cuando vuelve.',
  },
  {
    q: '¿Puedo facturar electrónicamente ante la DIAN?',
    a: 'Sí, en los planes que incluyen facturación electrónica. Te guiamos en la habilitación ante la DIAN desde el panel y luego emites facturas y documentos POS electrónicos.',
  },
  {
    q: '¿Necesito un contador para la contabilidad?',
    a: 'La contabilidad se hace sola con cada venta, compra y cierre de caja, y la ves en lenguaje sencillo. Aun así, te recomendamos que tu contador revise y apruebe la configuración y los cierres de mes.',
  },
  {
    q: '¿Cómo me pagan mis clientes?',
    a: 'Con Nequi, Bre-B, Daviplata, transferencia, contraentrega o en línea con Wompi (en los planes con pagos en línea). Tú eliges qué medios mostrar.',
  },
  {
    q: '¿Mis datos y los de mis clientes están seguros?',
    a: 'Sí. Usamos conexión cifrada, guardamos cifrada la información sensible y cumplimos la Ley 1581 de 2012. Puedes leer nuestra política de datos en esta misma página.',
  },
]);

// Después de `faqs`: en el cliente useHead evalúa la función al instante.
useHead(() => ({
  link: [{ rel: 'canonical', href: `${siteUrl}/` }],
  script: [
    {
      type: 'application/ld+json',
      // Datos estructurados: sin reseñas ni calificaciones (no las tenemos).
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Organization',
            '@id': `${siteUrl}/#organizacion`,
            name: 'VendeYa',
            url: `${siteUrl}/`,
            logo: `${siteUrl}/landing/logo-512.png`,
            email: links.email,
            areaServed: { '@type': 'Country', name: 'Colombia' },
          },
          {
            '@type': 'WebSite',
            '@id': `${siteUrl}/#sitio`,
            url: `${siteUrl}/`,
            name: 'VendeYa',
            inLanguage: 'es-CO',
            publisher: { '@id': `${siteUrl}/#organizacion` },
          },
          {
            '@type': 'SoftwareApplication',
            '@id': `${siteUrl}/#app`,
            name: 'VendeYa',
            applicationCategory: 'BusinessApplication',
            applicationSubCategory: 'Catálogo digital, punto de venta (POS) y contabilidad',
            operatingSystem: 'Web, Android, iOS, Windows, macOS',
            url: `${siteUrl}/`,
            image: `${siteUrl}/landing/og.jpg`,
            description,
            inLanguage: 'es-CO',
            areaServed: { '@type': 'Country', name: 'Colombia' },
            publisher: { '@id': `${siteUrl}/#organizacion` },
            featureList: LANDING_TOPICS.map((t) => t.linkText),
            ...(plans.value.length
              ? {
                  offers: {
                    '@type': 'AggregateOffer',
                    priceCurrency: 'COP',
                    lowPrice: Math.min(...plans.value.map((p) => p.priceMonthly)),
                    highPrice: Math.max(...plans.value.map((p) => p.priceMonthly)),
                    offerCount: plans.value.length,
                  },
                }
              : {}),
          },
          {
            '@type': 'FAQPage',
            '@id': `${siteUrl}/#preguntas`,
            mainEntity: faqs.value.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
          },
        ],
      }).replace(/</g, '\\u003c'),
    },
  ],
}));
</script>

<template>
  <LpShell>
    <!-- Portada -->
    <section class="lp-hero" aria-labelledby="lp-title">
      <div class="lp-hero-bg" aria-hidden="true"><div class="lp-grid-bg" /></div>
      <div class="lp-wrap lp-hero-in">
        <div class="lp-intro">
          <p v-if="accountingPlan" class="lp-pill"><b>Nuevo</b> Contabilidad automática desde el plan {{ accountingPlan }}</p>
          <p v-else class="lp-pill"><b>Colombia</b> Nequi, Bre-B y factura electrónica DIAN</p>
          <h1 id="lp-title" class="lp-h1">Vende por internet y en tu local con <span class="lp-grad">catálogo digital, POS y contabilidad</span></h1>
          <p class="lp-lead">Tu catálogo digital gratis, pedidos por WhatsApp, un sistema POS que funciona sin internet, inventario, factura electrónica DIAN y contabilidad automática. Hecho para emprendedores, tiendas, restaurantes y distribuidores de Colombia.</p>
          <div class="lp-cta-row">
            <a :href="links.register" class="lp-btn lp-btn-primary">Crear mi tienda gratis</a>
            <a v-if="demoUrl" :href="demoUrl" class="lp-btn lp-btn-ghost">Ver una tienda de ejemplo</a>
            <a v-else href="#como-funciona" class="lp-btn lp-btn-ghost">Ver cómo funciona</a>
          </div>
          <ul class="lp-checks" aria-label="Ventajas">
            <li><CircleCheck aria-hidden="true" />Plan gratis para siempre</li>
            <li><CircleCheck aria-hidden="true" />Sin tarjeta de crédito</li>
            <li><CircleCheck aria-hidden="true" />Nequi y Bre-B</li>
          </ul>
        </div>
        <div class="lp-stage">
          <div class="lp-browser">
            <div class="lp-browser-bar" aria-hidden="true"><i /><i /><i /><span>{{ links.panelHost || 'tu panel' }}</span></div>
            <LpPicture name="dashboard" :widths="[640, 960, 1440]" :width="2880" :height="1800" sizes="(min-width: 1200px) 620px, (min-width: 1024px) 50vw, 92vw" alt="Panel de VendeYa con las ventas del día, los pedidos y los chats abiertos" eager />
          </div>
          <div class="lp-phone">
            <div><LpPicture name="catalog" :widths="[300, 600]" :width="780" :height="1600" sizes="220px" alt="Catálogo en línea de una tienda de ejemplo visto en un celular" eager /></div>
          </div>
          <div class="lp-float lp-float-a" aria-hidden="true">
            <span class="lp-dot" style="background: #16a34a"><MessageCircle /></span>
            <span><strong>Nuevo pedido</strong>por WhatsApp</span>
          </div>
          <div class="lp-float lp-float-b" aria-hidden="true">
            <span class="lp-dot" style="background: #4f46e5"><WifiOff /></span>
            <span><strong>Sin internet</strong>la caja sigue vendiendo</span>
          </div>
        </div>
      </div>
    </section>

    <!-- Beneficios -->
    <section id="funciones" class="lp-section lp-section-alt" aria-labelledby="lp-benefits">
      <div class="lp-wrap">
        <div class="lp-head lp-reveal">
          <p class="lp-eyebrow">Todo lo que tu negocio necesita</p>
          <h2 id="lp-benefits" class="lp-h2">Deja de saltar entre cuadernos, chats y hojas de cálculo</h2>
          <p class="lp-lead">Lo que vendes en línea, por WhatsApp y en el mostrador queda en un mismo lugar, con el mismo inventario.</p>
        </div>
        <div class="lp-cards">
          <article v-for="b in benefits" :key="b.title" class="lp-card lp-reveal">
            <span class="lp-ico"><component :is="b.icon" aria-hidden="true" /></span>
            <h3 class="lp-h3">{{ b.title }}</h3>
            <p class="lp-text">{{ b.text }}</p>
          </article>
        </div>
      </div>
    </section>

    <!-- Cómo funciona -->
    <section id="como-funciona" class="lp-section" aria-labelledby="lp-how">
      <div class="lp-wrap">
        <div class="lp-head lp-reveal">
          <p class="lp-eyebrow">Cómo funciona</p>
          <h2 id="lp-how" class="lp-h2">Empiezas a vender en tres pasos</h2>
        </div>
        <ol class="lp-steps">
          <li v-for="(s, i) in steps" :key="s.title" class="lp-step lp-reveal">
            <span class="lp-step-n" aria-hidden="true">{{ i + 1 }}</span>
            <h3 class="lp-h3"><span class="sr-only">Paso {{ i + 1 }}: </span>{{ s.title }}</h3>
            <p class="lp-text">{{ s.text }}</p>
          </li>
        </ol>
      </div>
    </section>

    <!-- Módulos -->
    <section class="lp-section lp-section-alt" aria-labelledby="lp-modules" style="padding-top: 88px">
      <div class="lp-wrap">
        <div class="lp-head lp-reveal">
          <p class="lp-eyebrow">Por dentro</p>
          <h2 id="lp-modules" class="lp-h2">Así se ve VendeYa en tu día a día</h2>
          <p class="lp-lead">Capturas reales del producto con una tienda de demostración.</p>
        </div>
        <div class="lp-modules">
          <article v-for="m in modules" :id="m.id" :key="m.id" class="lp-module" :aria-labelledby="`m-${m.id}`">
            <div class="lp-module-copy lp-reveal">
              <p class="lp-eyebrow">{{ m.eyebrow }}</p>
              <h3 :id="`m-${m.id}`" class="lp-h2">{{ m.title }}</h3>
              <p class="lp-lead">{{ m.lead }}</p>
              <ul class="lp-bullets">
                <li v-for="b in m.bullets" :key="b"><Check aria-hidden="true" /><span>{{ b }}</span></li>
              </ul>
            </div>
            <div class="lp-shot lp-reveal">
              <div class="lp-browser">
                <div class="lp-browser-bar" aria-hidden="true"><i /><i /><i /><span>{{ links.panelHost || 'tu panel' }}</span></div>
                <LpPicture :name="m.shot.name" :widths="[640, 960, 1440]" :width="m.shot.w ?? 2880" :height="m.shot.h ?? 1800" sizes="(min-width: 1200px) 660px, (min-width: 1024px) 55vw, 92vw" :alt="m.shot.alt" />
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>

    <!-- Soluciones: enlaces internos a las páginas por necesidad (SEO) -->
    <section id="soluciones" class="lp-section" style="padding-bottom: 0" aria-labelledby="lp-solutions">
      <div class="lp-wrap">
        <div class="lp-head lp-reveal">
          <p class="lp-eyebrow">Soluciones</p>
          <h2 id="lp-solutions" class="lp-h2">¿Qué necesita tu negocio hoy?</h2>
          <p class="lp-lead">Empieza por lo que más te urge. Todo queda conectado en el mismo lugar.</p>
        </div>
        <div class="lp-cards">
          <NuxtLink v-for="t in LANDING_TOPICS" :key="t.slug" :to="`/${t.slug}`" class="lp-card lp-card-link lp-reveal">
            <h3 class="lp-h3">{{ t.linkText }}</h3>
            <p class="lp-text">{{ t.teaser }}</p>
            <span class="lp-more">Ver más <ChevronRight aria-hidden="true" /></span>
          </NuxtLink>
        </div>
      </div>
    </section>

    <!-- Para quién -->
    <section class="lp-section" aria-labelledby="lp-who">
      <div class="lp-wrap">
        <div class="lp-head lp-reveal">
          <p class="lp-eyebrow">Para quién es</p>
          <h2 id="lp-who" class="lp-h2">Hecho para cómo se vende en Colombia</h2>
          <p class="lp-lead">Desde el emprendimiento que vende por Instagram hasta el distribuidor con varias bodegas.</p>
        </div>
        <div class="lp-who">
          <article v-for="a in audiences" :key="a.title" class="lp-card lp-reveal">
            <span class="lp-ico"><component :is="a.icon" aria-hidden="true" /></span>
            <h3 class="lp-h3">{{ a.title }}</h3>
            <ul>
              <li v-for="i in a.items" :key="i">{{ i }}</li>
            </ul>
          </article>
        </div>
      </div>
    </section>

    <!-- Precios -->
    <section id="precios" class="lp-section lp-section-alt" aria-labelledby="lp-pricing">
      <div class="lp-wrap">
        <div class="lp-head lp-reveal" style="margin-bottom: 0">
          <p class="lp-eyebrow">Planes y precios</p>
          <h2 id="lp-pricing" class="lp-h2">Empieza gratis y crece cuando lo necesites</h2>
          <p class="lp-lead">Precios en pesos colombianos.<template v-if="free"> El plan {{ free.name }} cuesta {{ cop(0) }} para siempre.</template></p>
        </div>
        <LpPlans :plans="plans" :register="links.register" />
      </div>
    </section>

    <!-- Confianza -->
    <section id="seguridad" class="lp-section" aria-labelledby="lp-trust">
      <div class="lp-wrap">
        <div class="lp-head lp-reveal">
          <p class="lp-eyebrow"><ShieldCheck aria-hidden="true" style="width: 18px; height: 18px" />Seguridad y confianza</p>
          <h2 id="lp-trust" class="lp-h2">Tu información y la de tus clientes, cuidadas</h2>
        </div>
        <div class="lp-trust">
          <article v-for="t in trust" :key="t.title" class="lp-card lp-reveal">
            <span class="lp-ico"><component :is="t.icon" aria-hidden="true" /></span>
            <div>
              <h3 class="lp-h3">{{ t.title }}</h3>
              <p class="lp-text">{{ t.text }}</p>
            </div>
          </article>
        </div>
        <div class="lp-pay lp-reveal" aria-label="Medios de pago que aceptas">
          <span>Nequi</span><span>Bre-B</span><span>Daviplata</span><span>Transferencia</span><span>Contraentrega</span><span>Wompi</span><span>Datáfono</span>
        </div>
      </div>
    </section>

    <!-- Preguntas -->
    <section id="preguntas" class="lp-section lp-section-alt" aria-labelledby="lp-faq">
      <div class="lp-wrap">
        <div class="lp-head lp-reveal">
          <p class="lp-eyebrow">Preguntas frecuentes</p>
          <h2 id="lp-faq" class="lp-h2">Lo que más nos preguntan</h2>
        </div>
        <div class="lp-faq">
          <details v-for="f in faqs" :key="f.q">
            <summary>{{ f.q }}<Plus aria-hidden="true" /></summary>
            <p class="lp-faq-a">{{ f.a }}</p>
          </details>
        </div>
      </div>
    </section>

    <!-- CTA final -->
    <section class="lp-section" aria-labelledby="lp-final" style="padding-bottom: 0">
      <div class="lp-wrap">
        <div class="lp-final lp-reveal">
          <BarChart3 aria-hidden="true" style="width: 40px; height: 40px; margin: 0 auto 18px; opacity: 0.9" />
          <h2 id="lp-final" class="lp-h2">Tu tienda puede estar vendiendo hoy</h2>
          <p>Créala gratis en minutos. Sin tarjeta de crédito y sin saber de tecnología.</p>
          <div class="lp-cta-row">
            <a :href="links.register" class="lp-btn lp-btn-primary">Crear mi tienda gratis</a>
            <a v-if="links.whatsapp" :href="links.whatsapp" target="_blank" rel="noopener noreferrer" class="lp-btn lp-btn-ghost">Escríbenos por WhatsApp</a>
            <a :href="`mailto:${links.email}`" class="lp-btn lp-btn-ghost">Hablar con ventas</a>
          </div>
        </div>
      </div>
    </section>
  </LpShell>
</template>
