<script setup lang="ts">
defineProps<{ open: boolean; storeName: string; showAccept?: boolean }>();
const emit = defineEmits<{ close: []; accept: [] }>();
</script>

<template>
  <OverlayPanel :open="open" title="Política de tratamiento de datos" wide @close="emit('close')">
    <div class="space-y-4 px-5 py-4 text-[15px] leading-relaxed text-ink">
      <p>
        En cumplimiento de la <strong>Ley 1581 de 2012</strong> y el Decreto 1377 de 2013, <strong>{{ storeName }}</strong> (responsable del
        tratamiento) y VendeYa (encargado del tratamiento) te informan cómo usamos tus datos personales.
      </p>
      <div>
        <h3 class="font-bold">¿Qué datos pedimos?</h3>
        <p class="text-muted">Solo los necesarios para tu pedido: nombre, número de celular, dirección o barrio de entrega y las notas que escribas.</p>
      </div>
      <div>
        <h3 class="font-bold">¿Para qué?</h3>
        <p class="text-muted">
          Gestionar y entregar tu pedido, confirmarlo y darte su estado (también por WhatsApp), atender tus preguntas y cumplir obligaciones
          legales. Solo te enviaremos promociones si lo autorizas aparte (es opcional).
        </p>
      </div>
      <div>
        <h3 class="font-bold">Transferencia internacional</h3>
        <p class="text-muted">
          Para comunicarnos contigo usamos WhatsApp, de <strong>Meta Platforms</strong>, y para responder automáticamente algunas consultas
          usamos un <strong>proveedor de inteligencia artificial</strong>. Ambos pueden procesar datos fuera de Colombia, con medidas de
          seguridad y solo para estas finalidades.
        </p>
      </div>
      <div>
        <h3 class="font-bold">Tus derechos</h3>
        <p class="text-muted">
          Puedes conocer, actualizar, rectificar y pedir la supresión de tus datos, revocar la autorización y presentar quejas ante la
          Superintendencia de Industria y Comercio. Para ejercerlos, escríbele a {{ storeName }} por WhatsApp.
        </p>
      </div>
      <div>
        <h3 class="font-bold">Conservación y seguridad</h3>
        <p class="text-muted">Guardamos tus datos solo el tiempo necesario para estas finalidades y obligaciones legales, con controles de acceso y cifrado.</p>
      </div>
    </div>
    <template #footer>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn-ghost" @click="emit('close')">Cerrar</button>
        <button v-if="showAccept" type="button" class="btn-primary" @click="emit('accept')">Entendido, autorizo</button>
      </div>
    </template>
  </OverlayPanel>
</template>
