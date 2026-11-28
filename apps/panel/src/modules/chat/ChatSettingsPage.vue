<script setup lang="ts">
import { MessageSquareText, Pencil, Plus, Tag as TagIcon, Trash2 } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { chatApi, type QuickReply, type Tag } from './api';

const auth = useAuthStore();
const canEdit = computed(() => auth.hasRole('OWNER', 'ADMIN', 'CHAT_AGENT'));
const replies = ref<QuickReply[]>([]);
const tags = ref<Tag[]>([]);
const dialog = ref(false);
const editing = ref<QuickReply | null>(null);
const form = ref({ shortcut: '', content: '' });
const newTag = ref({ name: '', color: '#6366f1' });

async function load() {
  try {
    [replies.value, tags.value] = await Promise.all([chatApi.quickReplies(), chatApi.tagList()]);
  } catch (e) {
    notifyError(e);
  }
}
onMounted(load);

function open(q?: QuickReply) {
  editing.value = q ?? null;
  form.value = { shortcut: q?.shortcut ?? '', content: q?.content ?? '' };
  dialog.value = true;
}
async function save() {
  const shortcut = form.value.shortcut.trim().replace(/^\//, '').toLowerCase();
  if (!/^[a-z0-9_-]{1,30}$/.test(shortcut)) return toast.error('Atajo: minúsculas, números, guion o guion bajo (máx. 30)');
  if (!form.value.content.trim()) return toast.error('Escribe el contenido de la respuesta');
  try {
    if (editing.value) await chatApi.updateQuickReply(editing.value.id, { shortcut, content: form.value.content.trim() });
    else await chatApi.createQuickReply({ shortcut, content: form.value.content.trim() });
    dialog.value = false;
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo guardar');
  }
}
async function removeReply(q: QuickReply) {
  if (!(await confirm({ title: `¿Eliminar /${q.shortcut}?`, confirmLabel: 'Eliminar', danger: true }))) return;
  try {
    await chatApi.deleteQuickReply(q.id);
    await load();
  } catch (e) {
    notifyError(e);
  }
}
async function addTag() {
  if (!newTag.value.name.trim()) return;
  try {
    await chatApi.createTag({ name: newTag.value.name.trim(), color: newTag.value.color });
    newTag.value = { name: '', color: '#6366f1' };
    await load();
  } catch (e) {
    notifyError(e);
  }
}
async function removeTag(t: Tag) {
  if (!(await confirm({ title: `¿Eliminar la etiqueta “${t.name}”?`, confirmLabel: 'Eliminar', danger: true }))) return;
  try {
    await chatApi.deleteTag(t.id);
    await load();
  } catch (e) {
    notifyError(e);
  }
}
</script>

<template>
  <div class="page-container max-w-4xl space-y-6">
    <PageHeader title="Respuestas rápidas y etiquetas" description="Atajos para responder más rápido (escribe / en el chat) y etiquetas para organizar conversaciones." :back="{ name: 'chat' }" back-label="Chat" />
    <Card title="Respuestas rápidas" :padded="false">
      <template v-if="canEdit" #actions><Button size="sm" @click="open()"><Plus class="h-4 w-4" /> Nueva respuesta</Button></template>
      <EmptyState v-if="!replies.length" :icon="MessageSquareText" title="Sin respuestas rápidas" description="Ej.: /horario → “Atendemos de lunes a sábado de 8 a. m. a 6 p. m.”. Usa {nombre} para personalizar." />
      <ul v-else class="mt-4 divide-y divide-border border-t border-border">
        <li v-for="q in replies" :key="q.id" class="flex items-start gap-3 px-5 py-3">
          <span class="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-xs text-primary">/{{ q.shortcut }}</span>
          <p class="min-w-0 flex-1 whitespace-pre-wrap text-sm text-fg">{{ q.content }}</p>
          <template v-if="canEdit">
            <Button variant="ghost" size="icon-sm" :aria-label="`Editar /${q.shortcut}`" @click="open(q)"><Pencil class="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon-sm" :aria-label="`Eliminar /${q.shortcut}`" @click="removeReply(q)"><Trash2 class="h-4 w-4" /></Button>
          </template>
        </li>
      </ul>
    </Card>
    <Card title="Etiquetas">
      <form v-if="canEdit" class="mb-4 flex gap-2" @submit.prevent="addTag">
        <input v-model="newTag.color" type="color" class="h-9 w-10 cursor-pointer rounded-lg border border-border bg-surface p-1" aria-label="Color de la etiqueta" />
        <Input v-model="newTag.name" maxlength="30" placeholder="Nueva etiqueta (ej.: reclamo)" aria-label="Nombre de la etiqueta" class="flex-1" />
        <Button type="submit"><Plus class="h-4 w-4" /> Agregar</Button>
      </form>
      <p v-if="!tags.length" class="flex items-center gap-2 text-sm text-fg-muted"><TagIcon class="h-4 w-4" aria-hidden="true" /> Sin etiquetas todavía.</p>
      <ul v-else class="flex flex-wrap gap-2">
        <li v-for="t in tags" :key="t.id" class="inline-flex items-center gap-1.5 rounded-full border border-border py-1 pl-2 pr-1 text-sm">
          <span class="h-2.5 w-2.5 rounded-full" :style="{ background: t.color }" aria-hidden="true" />{{ t.name }}
          <button v-if="auth.hasRole('OWNER', 'ADMIN')" type="button" class="rounded-full p-0.5 text-fg-muted hover:bg-muted hover:text-fg" :aria-label="`Eliminar etiqueta ${t.name}`" @click="removeTag(t)"><Trash2 class="h-3.5 w-3.5" /></button>
        </li>
      </ul>
    </Card>
    <Dialog v-model:open="dialog" :title="editing ? 'Editar respuesta rápida' : 'Nueva respuesta rápida'" size="sm">
      <form id="qr-form" class="space-y-4" @submit.prevent="save">
        <FormField label="Atajo" for="qr-s" hint="Se usa escribiendo /atajo en el chat."><Input id="qr-s" v-model="form.shortcut" prefix="/" maxlength="31" data-autofocus /></FormField>
        <FormField label="Mensaje" for="qr-c" hint="Puedes usar {nombre} para el nombre del cliente."><Textarea id="qr-c" v-model="form.content" :rows="4" maxlength="1000" /></FormField>
      </form>
      <template #footer>
        <Button variant="outline" @click="dialog = false">Cancelar</Button>
        <Button type="submit" form="qr-form">Guardar</Button>
      </template>
    </Dialog>
  </div>
</template>
