<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { toTypedSchema } from '@vee-validate/zod';
import { CheckCircle2, KeyRound, LogOut, Monitor, Pencil, ShieldCheck, ShieldOff, Smartphone, Store } from 'lucide-vue-next';
import { useForm } from 'vee-validate';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { z } from 'zod';
import PageHeader from '@/components/PageHeader.vue';
import PasswordStrength from '@/components/PasswordStrength.vue';
import Alert from '@/components/ui/Alert.vue';
import Avatar from '@/components/ui/Avatar.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { confirm } from '@/composables/useConfirm';
import { errorMessage } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import type { AuthSession } from '@/lib/types';
import { describeUserAgent } from '@/lib/utils';
import { otpSchema, passwordSchema } from '@/lib/validation';
import { authApi } from '../auth/api';
import { merchantApi } from '@/modules/settings/api';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';

const auth = useAuthStore();
const router = useRouter();

// ── Nombre y nombre de la tienda ──
const canEditStore = computed(() => !!auth.currentMerchant && auth.hasRole('OWNER', 'ADMIN'));
const editing = ref(false);
const savingNames = ref(false);
const names = ref({ user: '', store: '' });
const nameErr = ref<{ user?: string; store?: string }>({});
function startEdit() {
  names.value = { user: auth.user?.name ?? '', store: auth.currentMerchant?.name ?? '' };
  nameErr.value = {};
  editing.value = true;
}
async function saveNames() {
  const user = names.value.user.replace(/\s+/g, ' ').trim();
  const store = names.value.store.replace(/\s+/g, ' ').trim();
  nameErr.value = {};
  if (user.length < 2) nameErr.value.user = 'Escribe tu nombre (mínimo 2 letras)';
  if (canEditStore.value && store.length < 2) nameErr.value.store = 'Escribe el nombre de la tienda (mínimo 2 letras)';
  if (nameErr.value.user || nameErr.value.store) return;
  savingNames.value = true;
  try {
    if (user !== auth.user?.name) await authApi.updateMe(user);
    if (canEditStore.value && store !== auth.currentMerchant?.name) await merchantApi.update({ name: store });
    await auth.loadMe();
    editing.value = false;
    toast.success('Datos actualizados');
  } catch (e) {
    notifyError(e, 'No se pudo guardar');
  } finally {
    savingNames.value = false;
  }
}

// ── Contraseña ──
const pwd = useForm({
  validationSchema: toTypedSchema(
    z
      .object({
        currentPassword: z.string({ required_error: 'Escribe tu contraseña actual' }).min(1, 'Escribe tu contraseña actual'),
        newPassword: passwordSchema,
        confirm: z.string({ required_error: 'Confirma la contraseña' }),
      })
      .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Las contraseñas no coinciden' })
      .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'Debe ser distinta a la actual' }),
  ),
});
const o = { validateOnModelUpdate: false };
const [currentPassword, cpAttrs] = pwd.defineField('currentPassword', o);
const [newPassword, npAttrs] = pwd.defineField('newPassword', o);
const [confirmPwd, cfAttrs] = pwd.defineField('confirm', o);

const changePassword = pwd.handleSubmit(async (v) => {
  try {
    await authApi.changePassword(v.currentPassword, v.newPassword);
    pwd.resetForm();
    toast.success('Contraseña actualizada', 'Cerramos tus demás sesiones por seguridad.');
    await loadSessions();
  } catch (e) {
    pwd.setFieldError('currentPassword', errorMessage(e));
  }
});

// ── MFA ──
const setup = ref<{ qrDataUrl: string; secret: string } | null>(null);
const setupOpen = ref(false);
const settingUp = ref(false);
const mfaCode = ref('');
const mfaError = ref<string | null>(null);
const mfaBusy = ref(false);
const disableOpen = ref(false);
const disable = ref({ code: '', password: '' });

async function startSetup() {
  settingUp.value = true;
  try {
    const r = await authApi.mfaSetup();
    setup.value = { qrDataUrl: r.qrDataUrl, secret: r.secret };
    mfaCode.value = '';
    mfaError.value = null;
    setupOpen.value = true;
  } catch (e) {
    notifyError(e, 'No se pudo iniciar la configuración');
  } finally {
    settingUp.value = false;
  }
}

/** Solo se muestran imágenes PNG en data URL generadas por nuestro API. */
const safeQr = (src: string) => (src.startsWith('data:image/png;base64,') ? src : '');

async function enableMfa() {
  const parsed = otpSchema.safeParse(mfaCode.value);
  if (!parsed.success) {
    mfaError.value = parsed.error.issues[0]?.message ?? 'Código inválido';
    return;
  }
  mfaBusy.value = true;
  try {
    await authApi.mfaEnable(parsed.data);
    setupOpen.value = false;
    setup.value = null;
    await auth.loadMe();
    toast.success('Verificación en dos pasos activada', 'Te pediremos un código al iniciar sesión.');
  } catch (e) {
    mfaError.value = errorMessage(e);
  } finally {
    mfaBusy.value = false;
  }
}

async function disableMfa() {
  const parsed = otpSchema.safeParse(disable.value.code);
  if (!parsed.success || !disable.value.password) {
    mfaError.value = 'Escribe tu contraseña y el código de 6 dígitos.';
    return;
  }
  mfaBusy.value = true;
  try {
    await authApi.mfaDisable(parsed.data, disable.value.password);
    disableOpen.value = false;
    disable.value = { code: '', password: '' };
    await auth.loadMe();
    toast.success('Verificación en dos pasos desactivada');
  } catch (e) {
    mfaError.value = errorMessage(e);
  } finally {
    mfaBusy.value = false;
  }
}

// ── Sesiones ──
const sessions = ref<AuthSession[] | null>(null);
async function loadSessions() {
  try {
    sessions.value = await authApi.sessions();
  } catch (e) {
    notifyError(e, 'No pudimos cargar tus sesiones');
  }
}
onMounted(loadSessions);

async function revoke(s: AuthSession) {
  const isCurrent = s.id === auth.sessionId;
  if (!(await confirm({ title: isCurrent ? '¿Cerrar esta sesión?' : '¿Cerrar la sesión en este dispositivo?', confirmLabel: 'Cerrar sesión', danger: true }))) return;
  if (isCurrent) return logout();
  try {
    await authApi.revokeSession(s.id);
    sessions.value = sessions.value?.filter((x) => x.id !== s.id) ?? null;
    toast.success('Sesión cerrada');
  } catch (e) {
    notifyError(e);
  }
}

async function logout() {
  await auth.logout();
  await router.replace({ name: 'login' });
}

const isMobileUa = (ua: string | null) => !!ua && /Android|iPhone|iPad|Mobile/.test(ua);
</script>

<template>
  <div class="page-container max-w-3xl space-y-6">
    <PageHeader title="Mi perfil" description="Tu cuenta, contraseña y seguridad." />

    <Card>
      <div class="flex items-center gap-4">
        <Avatar :name="auth.user?.name" size="lg" />
        <div class="min-w-0 flex-1">
          <p class="truncate font-semibold text-fg">{{ auth.user?.name }}</p>
          <p class="truncate text-sm text-fg-muted">{{ auth.user?.email }}</p>
        </div>
        <Badge v-if="auth.emailVerified" variant="success"><CheckCircle2 class="h-3 w-3" aria-hidden="true" /> Correo verificado</Badge>
        <Badge v-else variant="warning">Correo sin verificar</Badge>
        <Button v-if="!editing" variant="outline" size="sm" @click="startEdit"><Pencil class="h-4 w-4" /> Editar</Button>
      </div>
      <p v-if="!editing && auth.currentMerchant" class="mt-3 flex items-center gap-2 border-t border-border pt-3 text-sm text-fg-muted">
        <Store class="h-4 w-4" aria-hidden="true" /> Tienda: <span class="font-medium text-fg">{{ auth.currentMerchant.name }}</span>
      </p>
      <form v-if="editing" class="mt-4 grid gap-4 border-t border-border pt-4 sm:grid-cols-2" novalidate @submit.prevent="saveNames">
        <FormField label="Tu nombre" for="me-name" :error="nameErr.user">
          <Input id="me-name" v-model="names.user" maxlength="80" autocomplete="name" />
        </FormField>
        <FormField v-if="canEditStore" label="Nombre de la tienda" for="me-store" :error="nameErr.store" hint="Así la ven tus clientes en el catálogo, WhatsApp y facturas.">
          <Input id="me-store" v-model="names.store" maxlength="80" autocomplete="organization" />
        </FormField>
        <p v-else-if="auth.currentMerchant" class="text-sm text-fg-muted sm:pt-7">Solo el dueño o un administrador puede cambiar el nombre de la tienda.</p>
        <div class="flex justify-end gap-2 sm:col-span-2">
          <Button type="button" variant="outline" @click="editing = false">Cancelar</Button>
          <Button type="submit" :loading="savingNames">Guardar</Button>
        </div>
      </form>
    </Card>

    <form novalidate @submit="changePassword">
      <Card title="Contraseña" description="Al cambiarla cerraremos tus sesiones en otros dispositivos.">
        <div class="grid gap-4 sm:grid-cols-2">
          <FormField label="Contraseña actual" for="cp" :error="pwd.errors.value.currentPassword" class="sm:col-span-2">
            <Input id="cp" v-model="currentPassword" v-bind="cpAttrs" type="password" autocomplete="current-password" :invalid="!!pwd.errors.value.currentPassword" class="sm:max-w-sm" />
          </FormField>
          <FormField label="Nueva contraseña" for="np" :error="pwd.errors.value.newPassword" hint="Mínimo 10 caracteres, con letras y números.">
            <Input id="np" v-model="newPassword" v-bind="npAttrs" type="password" autocomplete="new-password" :invalid="!!pwd.errors.value.newPassword" />
          </FormField>
          <FormField label="Confirmar nueva contraseña" for="cf" :error="pwd.errors.value.confirm">
            <Input id="cf" v-model="confirmPwd" v-bind="cfAttrs" type="password" autocomplete="new-password" :invalid="!!pwd.errors.value.confirm" />
          </FormField>
          <PasswordStrength :value="newPassword" class="sm:col-span-2" />
        </div>
        <template #footer>
          <Button type="submit" :loading="pwd.isSubmitting.value"><KeyRound class="h-4 w-4" /> Cambiar contraseña</Button>
        </template>
      </Card>
    </form>

    <Card id="seguridad" title="Verificación en dos pasos" description="Además de tu contraseña, te pediremos un código de una app como Google Authenticator, Microsoft Authenticator o Authy.">
      <div v-if="auth.user?.mfaEnabled" class="flex flex-wrap items-center gap-3">
        <span class="flex h-10 w-10 items-center justify-center rounded-xl bg-success/10 text-success"><ShieldCheck class="h-5 w-5" aria-hidden="true" /></span>
        <p class="flex-1 text-sm text-fg"><span class="font-medium">Activada.</span> <span class="text-fg-muted">Tu cuenta está protegida.</span></p>
        <Button variant="outline" @click="(mfaError = null), (disableOpen = true)"><ShieldOff class="h-4 w-4" /> Desactivar</Button>
      </div>
      <div v-else class="flex flex-wrap items-center gap-3">
        <span class="flex h-10 w-10 items-center justify-center rounded-xl bg-warning/10 text-warning"><ShieldOff class="h-5 w-5" aria-hidden="true" /></span>
        <p class="flex-1 text-sm text-fg">
          <span class="font-medium">Desactivada.</span>
          <span class="text-fg-muted">{{ auth.hasRole('OWNER', 'ADMIN') ? ' Muy recomendada para propietarios y administradores.' : ' Recomendada para proteger tu cuenta.' }}</span>
        </p>
        <Button :loading="settingUp" @click="startSetup"><ShieldCheck class="h-4 w-4" /> Activar</Button>
      </div>
    </Card>

    <Card title="Sesiones activas" description="Dispositivos donde tu cuenta está abierta. Cierra las que no reconozcas." :padded="false">
      <div v-if="!sessions" class="space-y-3 p-5"><Skeleton v-for="i in 2" :key="i" class="h-10" /></div>
      <ul v-else class="mt-4 divide-y divide-border border-t border-border">
        <li v-for="s in sessions" :key="s.id" class="flex items-center gap-3 px-5 py-3">
          <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-fg-muted">
            <Smartphone v-if="isMobileUa(s.userAgent)" class="h-4 w-4" aria-hidden="true" />
            <Monitor v-else class="h-4 w-4" aria-hidden="true" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-2 text-sm font-medium text-fg">
              {{ describeUserAgent(s.userAgent) }}
              <Badge v-if="s.id === auth.sessionId" variant="success" dot>Esta sesión</Badge>
            </p>
            <p class="truncate text-xs text-fg-muted">IP {{ s.ip ?? 'desconocida' }} · último uso {{ formatDateTime(s.lastUsedAt) }} · inicio {{ formatDateTime(s.createdAt) }}</p>
          </div>
          <Button variant="ghost" size="sm" @click="revoke(s)">Cerrar</Button>
        </li>
      </ul>
      <template #footer>
        <Button variant="outline" @click="logout"><LogOut class="h-4 w-4" /> Cerrar sesión en este dispositivo</Button>
      </template>
    </Card>

    <Dialog v-model:open="setupOpen" title="Activar verificación en dos pasos" size="md">
      <div v-if="setup" class="space-y-5">
        <ol class="list-decimal space-y-1 pl-5 text-sm text-fg-muted">
          <li>Abre tu app de autenticación y escanea este código QR.</li>
          <li>Escribe el código de 6 dígitos que aparece en la app.</li>
        </ol>
        <div class="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          <img :src="safeQr(setup.qrDataUrl)" alt="Código QR para configurar la verificación en dos pasos" width="176" height="176" class="h-44 w-44 rounded-xl border border-border bg-white p-2" />
          <div class="min-w-0 text-sm">
            <p class="text-fg-muted">¿No puedes escanear? Escribe esta clave en la app:</p>
            <code class="mt-1 block select-all break-all rounded-lg bg-muted px-3 py-2 font-mono text-xs text-fg">{{ setup.secret }}</code>
          </div>
        </div>
        <Alert v-if="mfaError" variant="danger">{{ mfaError }}</Alert>
        <FormField label="Código de verificación" for="mfa-code">
          <Input
            id="mfa-code"
            v-model="mfaCode"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="6"
            placeholder="000000"
            class="h-11 max-w-[12rem] [&_input]:text-center [&_input]:text-lg [&_input]:tracking-[0.4em]"
            data-autofocus
            @keydown.enter.prevent="enableMfa"
          />
        </FormField>
      </div>
      <template #footer>
        <Button variant="outline" @click="setupOpen = false">Cancelar</Button>
        <Button :loading="mfaBusy" @click="enableMfa">Activar</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="disableOpen" title="Desactivar verificación en dos pasos" description="Tu cuenta quedará protegida solo con la contraseña." size="sm">
      <div class="space-y-4">
        <Alert v-if="mfaError" variant="danger">{{ mfaError }}</Alert>
        <FormField label="Contraseña" for="dis-pass">
          <Input id="dis-pass" v-model="disable.password" type="password" autocomplete="current-password" data-autofocus />
        </FormField>
        <FormField label="Código de la app" for="dis-code">
          <Input id="dis-code" v-model="disable.code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" />
        </FormField>
      </div>
      <template #footer>
        <Button variant="outline" @click="disableOpen = false">Cancelar</Button>
        <Button variant="danger" :loading="mfaBusy" @click="disableMfa">Desactivar</Button>
      </template>
    </Dialog>
  </div>
</template>
