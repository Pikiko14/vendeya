<script setup lang="ts">
/** Términos y condiciones del servicio. BORRADOR: requiere revisión legal. */
const links = useLandingLinks();
const siteUrl = String(useRuntimeConfig().public.siteUrl || '').replace(/\/$/, '');
useSeoMeta({
  title: 'Términos y condiciones · VendeYa',
  description: 'Condiciones de uso de la plataforma VendeYa para comercios.',
  // Borrador: no se indexa hasta la revisión legal.
  robots: 'noindex, follow',
});
useHead({ link: [{ rel: 'canonical', href: `${siteUrl}/terminos` }] });
</script>

<template>
  <LpShell>
    <article class="lp-wrap">
      <div class="lp-legal">
        <p class="lp-eyebrow">Legal</p>
        <h1>Términos y condiciones</h1>
        <p class="lp-draft" role="note">BORRADOR PENDIENTE DE REVISIÓN LEGAL. Este texto es una base de trabajo y no debe considerarse la versión definitiva.</p>

        <h2>1. El servicio</h2>
        <p>
          VendeYa ofrece a comercios un catálogo en línea, atención por WhatsApp, punto de venta, inventario, facturación electrónica y
          contabilidad, según el plan contratado. [Pendiente: razón social y NIT del prestador.]
        </p>

        <h2>2. Tu cuenta</h2>
        <ul>
          <li>Debes dar información verdadera y mantener segura tu contraseña. Te recomendamos activar la verificación en dos pasos.</li>
          <li>Eres responsable de lo que hagan las personas a las que des acceso a tu cuenta.</li>
        </ul>

        <h2>3. Planes y pagos</h2>
        <ul>
          <li>Los precios vigentes son los publicados en la página de precios y en tu panel, en pesos colombianos.</li>
          <li>Puedes pagar mes a mes o por año. Algunos servicios, como los mensajes de campañas por WhatsApp, tienen un costo adicional por uso que se informa antes de usarlos.</li>
          <li>[Pendiente: renovación, cambios de plan, cancelación, reembolsos e impuestos.]</li>
        </ul>

        <h2>4. Tu contenido y tus clientes</h2>
        <p>
          Los productos, imágenes y textos que publicas son tuyos y eres responsable de ellos. Como comercio, eres el responsable del
          tratamiento de los datos de tus clientes según la Ley 1581 de 2012 y de cumplir tus obligaciones tributarias y de protección al
          consumidor.
        </p>

        <h2>5. Facturación electrónica y contabilidad</h2>
        <p>
          La plataforma te ayuda a emitir documentos electrónicos y genera registros contables automáticos. La validez tributaria de tu
          información y la revisión de tu contabilidad siguen siendo responsabilidad tuya y de tu contador.
        </p>

        <h2>6. Uso aceptable</h2>
        <p>No puedes usar VendeYa para actividades ilegales, enviar mensajes no autorizados (spam) ni vender productos prohibidos. [Pendiente: lista detallada y consecuencias.]</p>

        <h2>7. Disponibilidad y responsabilidad</h2>
        <p>[Pendiente: niveles de servicio, mantenimiento programado y límites de responsabilidad.]</p>

        <h2>8. Contacto</h2>
        <p>Escríbenos a <a :href="`mailto:${links.email}`">{{ links.email }}</a>.</p>
      </div>
    </article>
  </LpShell>
</template>
