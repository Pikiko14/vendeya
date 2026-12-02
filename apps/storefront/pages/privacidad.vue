<script setup lang="ts">
/** Política de tratamiento de datos (Ley 1581 de 2012). BORRADOR: requiere revisión legal. */
const links = useLandingLinks();
const siteUrl = String(useRuntimeConfig().public.siteUrl || '').replace(/\/$/, '');
useSeoMeta({
  title: 'Política de tratamiento de datos · VendeYa',
  description: 'Cómo trata VendeYa los datos personales de comercios y de sus clientes, conforme a la Ley 1581 de 2012.',
  // Borrador: no se indexa hasta la revisión legal.
  robots: 'noindex, follow',
});
useHead({ link: [{ rel: 'canonical', href: `${siteUrl}/privacidad` }] });
</script>

<template>
  <LpShell>
    <article class="lp-wrap">
      <div class="lp-legal">
        <p class="lp-eyebrow">Legal</p>
        <h1>Política de tratamiento de datos personales</h1>
        <p class="lp-draft" role="note">BORRADOR PENDIENTE DE REVISIÓN LEGAL. Este texto es una base de trabajo y no debe considerarse la versión definitiva.</p>

        <h2>1. Quiénes somos</h2>
        <p>
          VendeYa es una plataforma tecnológica que permite a comercios de Colombia vender en línea, por WhatsApp y en su local. Esta política
          explica cómo tratamos los datos personales conforme a la Ley 1581 de 2012 y el Decreto 1377 de 2013 (compilado en el Decreto 1074 de
          2015). [Pendiente: razón social, NIT, domicilio y datos de contacto del responsable.]
        </p>

        <h2>2. Dos papeles distintos</h2>
        <ul>
          <li><strong>Datos de los comercios</strong> (quienes crean una cuenta): VendeYa es responsable del tratamiento.</li>
          <li>
            <strong>Datos de los clientes de cada comercio</strong> (quienes compran en sus catálogos): el comercio es el responsable y VendeYa
            actúa como encargado, tratándolos solo para prestarle el servicio al comercio.
          </li>
        </ul>

        <h2>3. Qué datos tratamos y para qué</h2>
        <ul>
          <li>Del comercio: nombre, correo, celular y datos del negocio, para prestar el servicio, enviar comunicaciones operativas, facturar y cumplir obligaciones legales.</li>
          <li>De sus clientes: nombre, celular, dirección o barrio de entrega y notas del pedido, para gestionar y entregar pedidos, confirmarlos e informar su estado (también por WhatsApp).</li>
          <li>Las promociones solo se envían a quienes las autorizan por separado; es opcional.</li>
        </ul>

        <h2>4. Transferencia y transmisión internacional</h2>
        <p>
          Para algunas funciones usamos proveedores que pueden procesar datos fuera de Colombia, como Meta (WhatsApp) y un proveedor de
          inteligencia artificial en los planes que lo incluyen, con medidas de seguridad y solo para estas finalidades.
        </p>

        <h2>5. Derechos de los titulares</h2>
        <p>
          Puedes conocer, actualizar, rectificar y pedir la supresión de tus datos, solicitar prueba de la autorización, ser informado del uso que
          se les da, revocar la autorización y presentar quejas ante la Superintendencia de Industria y Comercio.
        </p>
        <p>
          Si eres comercio, puedes ejercerlos desde tu perfil en el panel o escribiendo a <a :href="`mailto:${links.email}`">{{ links.email }}</a>. Si
          eres cliente de una tienda, escríbele directamente a ese comercio; nosotros lo apoyamos para responderte. [Pendiente: plazos de
          respuesta y procedimiento de consultas y reclamos.]
        </p>

        <h2>6. Seguridad</h2>
        <p>
          Usamos conexión cifrada (HTTPS), guardamos cifrada la información sensible (por ejemplo, llaves de pasarelas de pago y documentos de
          identidad), controlamos el acceso por roles y ofrecemos verificación en dos pasos.
        </p>

        <h2>7. Vigencia</h2>
        <p>[Pendiente: fecha de entrada en vigencia y periodo de conservación de los datos.]</p>
      </div>
    </article>
  </LpShell>
</template>
