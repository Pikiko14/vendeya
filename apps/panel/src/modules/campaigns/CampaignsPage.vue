<script setup lang="ts">
import { formatCOP, formatDateTime } from '@vendeya/shared';
import { ChevronRight, Megaphone, Plus } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { CAMPAIGN_STATUS, campaignsApi, type Campaign } from './api';

const auth = useAuthStore();
const allowed = computed(() => auth.can('campaigns'));
const items = ref<Campaign[] | null>(null);
onMounted(async () => {
  if (!allowed.value) return;
  try {
    items.value = await campaignsApi.list();
  } catch (e) {
    notifyError(e, 'No pudimos cargar las campañas');
    items.value = [];
  }
});
</script>

<template>
  <div class="page-container max-w-5xl">
    <PageHeader title="Campañas de WhatsApp" description="Mensajes masivos con plantillas aprobadas por Meta, solo a clientes que aceptaron recibir marketing.">
      <template v-if="allowed && auth.hasRole('OWNER', 'ADMIN')" #actions><Button :to="{ name: 'campaign-new' }"><Plus class="h-4 w-4" /> Nueva campaña</Button></template>
    </PageHeader>
    <template v-if="!allowed">
      <PlanLock feature="campaigns" description="Envía promociones a tus clientes con opt-in de marketing y mide ventas atribuidas. Disponible desde el plan Pro con WhatsApp Cloud API." />
      <p class="mt-4 text-sm text-fg-muted">Las campañas solo funcionan con la conexión oficial (Cloud API). La conexión por QR no permite envíos masivos porque pone en riesgo tu número.</p>
    </template>
    <Card v-else :padded="false">
      <div v-if="!items" class="space-y-2 p-5"><Skeleton v-for="i in 3" :key="i" class="h-14" /></div>
      <EmptyState v-else-if="!items.length" :icon="Megaphone" title="Aún no has enviado campañas" description="Crea tu primera campaña: elige una plantilla de marketing, segmenta tu audiencia y revisa el costo antes de enviar.">
        <Button v-if="auth.hasRole('OWNER', 'ADMIN')" :to="{ name: 'campaign-new' }"><Plus class="h-4 w-4" /> Crear campaña</Button>
      </EmptyState>
      <ul v-else class="divide-y divide-border">
        <li v-for="c in items" :key="c.id">
          <RouterLink :to="{ name: 'campaign', params: { id: c.id } }" class="flex items-center gap-3 px-5 py-4 hover:bg-muted/40">
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium text-fg">{{ c.name }}</p>
              <p class="text-xs text-fg-muted">
                {{ c.recipientsCount.toLocaleString('es-CO') }} destinatarios · costo estimado {{ formatCOP(c.estimatedCost) }} ·
                {{ c.sentAt ? `enviada ${formatDateTime(c.sentAt)}` : c.scheduledAt ? `programada ${formatDateTime(c.scheduledAt)}` : `creada ${formatDateTime(c.createdAt)}` }}
              </p>
            </div>
            <Badge :variant="CAMPAIGN_STATUS[c.status].variant">{{ CAMPAIGN_STATUS[c.status].label }}</Badge>
            <ChevronRight class="h-4 w-4 text-fg-muted" aria-hidden="true" />
          </RouterLink>
        </li>
      </ul>
    </Card>
  </div>
</template>
