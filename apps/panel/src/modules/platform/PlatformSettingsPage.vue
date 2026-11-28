<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { Plus, Trash2 } from 'lucide-vue-next';
import { onMounted, reactive, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { toApiError } from '@/lib/errors';
import { toast } from '@/stores/toast';
import { platformApi, type SettingKey } from './api';

type Tariffs = { marketingCOP: number; utilityCOP: number; serviceCOP: number; freeServicePerMonth: number };
type Pack = { code: string; credits: number; priceCOP: number };
type Models = { bot: string; extraction: string; vision: string; marketing: string };

const loaded = ref(false);
const wa = reactive<Tariffs>({ marketingCOP: 0, utilityCOP: 0, serviceCOP: 0, freeServicePerMonth: 0 });
const packs = ref<Pack[]>([]);
const models = reactive<Models>({ bot: '', extraction: '', vision: '', marketing: '' });
const costs = reactive<Record<keyof Models, number>>({ bot: 0, extraction: 0, vision: 0, marketing: 0 });
const errors = reactive<Record<SettingKey, string[]>>({ waTariffs: [], aiCreditPacks: [], aiModels: [], aiCreditCost: [] });
const saving = ref<SettingKey | null>(null);

onMounted(async () => {
  const [t, p, m, c] = await Promise.all([
    platformApi.setting<Tariffs>('waTariffs').catch(() => null),
    platformApi.setting<Pack[]>('aiCreditPacks').catch(() => null),
    platformApi.setting<Models>('aiModels').catch(() => null),
    platformApi.setting<Record<keyof Models, number>>('aiCreditCost').catch(() => null),
  ]);
  if (t) Object.assign(wa, t);
  packs.value = p ?? [];
  if (m) Object.assign(models, m);
  if (c) Object.assign(costs, c);
  loaded.value = true;
});

const nums = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v])) as T;

async function save(key: SettingKey) {
  errors[key] = [];
  saving.value = key;
  const value =
    key === 'waTariffs' ? nums({ ...wa }) : key === 'aiCreditPacks' ? packs.value.map((p) => nums({ ...p, code: p.code.trim().toUpperCase() })) : key === 'aiModels' ? { ...models } : nums({ ...costs });
  try {
    await platformApi.setSetting(key, value);
    toast.success('Configuración guardada');
  } catch (e) {
    errors[key] = toApiError(e).messages;
  } finally {
    saving.value = null;
  }
}
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Configuración de la plataforma" description="Valores globales validados en el servidor. Cada cambio queda en la auditoría." />
    <Skeleton v-if="!loaded" class="h-64" />
    <template v-else>
      <Card title="Tarifas de WhatsApp (referencia para estimaciones)">
        <Alert v-if="errors.waTariffs.length" variant="danger" class="mb-4"><p v-for="m in errors.waTariffs" :key="m">{{ m }}</p></Alert>
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FormField label="Marketing por mensaje" for="wa-mk"><Input id="wa-mk" v-model="wa.marketingCOP" type="number" min="0" prefix="$" /></FormField>
          <FormField label="Utilidad por mensaje" for="wa-ut"><Input id="wa-ut" v-model="wa.utilityCOP" type="number" min="0" prefix="$" /></FormField>
          <FormField label="Servicio por mensaje" for="wa-sv"><Input id="wa-sv" v-model="wa.serviceCOP" type="number" min="0" prefix="$" /></FormField>
          <FormField label="Servicio gratis al mes" for="wa-free"><Input id="wa-free" v-model="wa.freeServicePerMonth" type="number" min="0" /></FormField>
        </div>
        <template #footer><Button :loading="saving === 'waTariffs'" @click="save('waTariffs')">Guardar</Button></template>
      </Card>

      <Card title="Paquetes de créditos de IA">
        <Alert v-if="errors.aiCreditPacks.length" variant="danger" class="mb-4"><p v-for="m in errors.aiCreditPacks" :key="m">{{ m }}</p></Alert>
        <div class="space-y-2">
          <div v-for="(p, i) in packs" :key="i" class="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
            <FormField label="Código" :for="`pk-c-${i}`"><Input :id="`pk-c-${i}`" v-model="p.code" maxlength="20" placeholder="AI_500" /></FormField>
            <FormField label="Créditos" :for="`pk-n-${i}`"><Input :id="`pk-n-${i}`" v-model="p.credits" type="number" min="1" /></FormField>
            <FormField label="Precio" :for="`pk-p-${i}`" :hint="formatCOP(Number(p.priceCOP) || 0)"><Input :id="`pk-p-${i}`" v-model="p.priceCOP" type="number" min="0" prefix="$" /></FormField>
            <Button variant="ghost" size="icon" :aria-label="`Quitar paquete ${p.code}`" class="mb-5" @click="packs.splice(i, 1)"><Trash2 class="h-4 w-4" /></Button>
          </div>
          <Button v-if="packs.length < 10" variant="outline" size="sm" @click="packs.push({ code: '', credits: 100, priceCOP: 0 })"><Plus class="h-4 w-4" /> Agregar paquete</Button>
        </div>
        <template #footer><Button :loading="saving === 'aiCreditPacks'" @click="save('aiCreditPacks')">Guardar</Button></template>
      </Card>

      <Card title="Modelos de IA por tarea" description="Identificadores de modelo de Claude (ej.: claude-haiku-…, claude-sonnet-…).">
        <Alert v-if="errors.aiModels.length" variant="danger" class="mb-4"><p v-for="m in errors.aiModels" :key="m">{{ m }}</p></Alert>
        <div class="grid gap-4 sm:grid-cols-2">
          <FormField v-for="k in ['bot', 'extraction', 'vision', 'marketing'] as const" :key="k" :label="{ bot: 'Bot', extraction: 'Extracción', vision: 'Visión', marketing: 'Marketing' }[k]" :for="`md-${k}`">
            <Input :id="`md-${k}`" v-model="models[k]" spellcheck="false" class="font-mono" />
          </FormField>
        </div>
        <template #footer><Button :loading="saving === 'aiModels'" @click="save('aiModels')">Guardar</Button></template>
      </Card>

      <Card title="Créditos por uso" description="Cuántos créditos descuenta cada llamada según la tarea.">
        <Alert v-if="errors.aiCreditCost.length" variant="danger" class="mb-4"><p v-for="m in errors.aiCreditCost" :key="m">{{ m }}</p></Alert>
        <div class="grid gap-4 sm:grid-cols-4">
          <FormField v-for="k in ['bot', 'extraction', 'vision', 'marketing'] as const" :key="k" :label="{ bot: 'Bot', extraction: 'Extracción', vision: 'Visión', marketing: 'Marketing' }[k]" :for="`cc-${k}`">
            <Input :id="`cc-${k}`" v-model="costs[k]" type="number" min="0" max="100" />
          </FormField>
        </div>
        <template #footer><Button :loading="saving === 'aiCreditCost'" @click="save('aiCreditCost')">Guardar</Button></template>
      </Card>
    </template>
  </div>
</template>
