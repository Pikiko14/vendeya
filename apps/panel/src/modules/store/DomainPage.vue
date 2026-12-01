<script setup lang="ts">
import { PUBLIC_DOMAIN } from '@/lib/domain';
import { CheckCircle2, Clock, Copy, Globe, RefreshCw } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { storeApi, type DomainStatus } from './api';

const auth = useAuthStore();
const allowed = computed(() => auth.can('customDomain'));
const status = ref<DomainStatus | null>(null);
const domain = ref('');
const busy = ref(false);

onMounted(async () => {
  if (!allowed.value) return;
  try {
    status.value = await storeApi.domain();
    domain.value = status.value.domain ?? '';
  } catch (e) {
    notifyError(e);
  }
});

async function save() {
  const d = domain.value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (d && !/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(d)) return toast.error('Dominio inválido. Ejemplo: tienda.minegocio.com');
  busy.value = true;
  try {
    status.value = await storeApi.setDomain(d || null);
    toast.success(d ? 'Dominio guardado' : 'Dominio eliminado', d ? 'Configura los registros DNS y luego verifica.' : undefined);
  } catch (e) {
    notifyError(e, 'No se pudo guardar el dominio');
  } finally {
    busy.value = false;
  }
}

async function remove() {
  if (!(await confirm({ title: '¿Quitar el dominio propio?', description: `Tu tienda seguirá disponible en ${PUBLIC_DOMAIN}.`, confirmLabel: 'Quitar', danger: true }))) return;
  domain.value = '';
  await save();
}

async function verify() {
  busy.value = true;
  try {
    status.value = await storeApi.verifyDomain();
    if (status.value.verified) toast.success('¡Dominio verificado!', 'Activaremos el certificado HTTPS automáticamente.');
    else toast.warning('Aún no vemos el registro TXT', 'Los cambios de DNS pueden tardar hasta 24 horas en propagarse.');
  } catch (e) {
    notifyError(e, 'No se pudo verificar');
  } finally {
    busy.value = false;
  }
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success('Copiado');
  } catch {
    toast.error('No se pudo copiar');
  }
}
</script>

<template>
  <div class="page-container max-w-3xl space-y-6">
    <PageHeader title="Dominio propio" description="Usa tu propio dominio (tienda.minegocio.com) con HTTPS automático." :back="{ name: 'store-design' }" back-label="Diseño" />
    <PlanLock v-if="!allowed" feature="customDomain" description="Conecta tu propio dominio con certificado HTTPS gratis. Disponible desde el plan Pro." />
    <template v-else>
      <Card v-if="!status"><Skeleton :lines="3" /></Card>
      <template v-else>
        <Card title="Tu dominio">
          <template v-if="status.domain" #actions>
            <Badge :variant="status.verified ? 'success' : 'warning'" dot>{{ status.verified ? 'Verificado' : 'Pendiente de verificación' }}</Badge>
          </template>
          <form class="flex flex-col gap-2 sm:flex-row sm:items-end" @submit.prevent="save">
            <FormField label="Dominio" for="dom" class="flex-1">
              <Input id="dom" v-model="domain" placeholder="tienda.minegocio.com" maxlength="253" autocomplete="off" spellcheck="false" :disabled="!auth.hasRole('OWNER')">
                <template #leading><Globe class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
              </Input>
            </FormField>
            <Button v-if="auth.hasRole('OWNER')" type="submit" :loading="busy">Guardar</Button>
            <Button v-if="status.domain && auth.hasRole('OWNER')" variant="ghost" @click="remove">Quitar</Button>
          </form>
          <p v-if="!auth.hasRole('OWNER')" class="mt-2 text-xs text-fg-muted">Solo el propietario puede cambiar el dominio.</p>
          <p class="mt-3 text-sm text-fg-muted">Direcciones incluidas: <span v-for="(u, i) in status.defaultUrls" :key="u" class="font-medium text-fg">{{ u }}{{ i < status.defaultUrls.length - 1 ? ' · ' : '' }}</span></p>
        </Card>

        <Card v-if="status.instructions && !status.verified" title="Configura tu DNS" description="En el panel de tu proveedor de dominio (GoDaddy, Namecheap, Cloudflare…) crea estos dos registros:">
          <div class="space-y-3">
            <div v-for="r in [{ type: 'TXT', ...status.instructions.txt }, { type: 'CNAME', ...status.instructions.cname }]" :key="r.type" class="rounded-xl border border-border p-3">
              <Badge variant="primary">{{ r.type }}</Badge>
              <dl class="mt-2 grid gap-2 text-sm sm:grid-cols-[5rem_1fr]">
                <dt class="text-fg-muted">Nombre</dt>
                <dd class="flex items-center gap-2 break-all font-mono text-xs">{{ r.name }} <button type="button" class="rounded p-1 text-fg-muted hover:text-fg" :aria-label="`Copiar nombre ${r.type}`" @click="copy(r.name)"><Copy class="h-3.5 w-3.5" /></button></dd>
                <dt class="text-fg-muted">Valor</dt>
                <dd class="flex items-center gap-2 break-all font-mono text-xs">{{ r.value }} <button type="button" class="rounded p-1 text-fg-muted hover:text-fg" :aria-label="`Copiar valor ${r.type}`" @click="copy(r.value)"><Copy class="h-3.5 w-3.5" /></button></dd>
              </dl>
            </div>
          </div>
          <Alert variant="info" :icon="Clock" class="mt-4">Los cambios de DNS pueden tardar desde minutos hasta 24 horas. Nunca accedemos a tu sitio: solo leemos el registro TXT.</Alert>
          <template #footer><Button :loading="busy" @click="verify"><RefreshCw class="h-4 w-4" /> Verificar ahora</Button></template>
        </Card>
        <Alert v-else-if="status.verified" variant="success" :icon="CheckCircle2" title="Todo listo">Tu tienda responde en https://{{ status.domain }}.</Alert>
      </template>
    </template>
  </div>
</template>
