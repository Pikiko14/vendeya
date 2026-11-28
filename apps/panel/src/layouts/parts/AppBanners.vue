<script setup lang="ts">
import { MailWarning, ShieldAlert } from 'lucide-vue-next';
import { ref } from 'vue';
import Button from '@/components/ui/Button.vue';
import { notifyError } from '@/lib/notify';
import { authApi } from '@/modules/auth/api';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';

const auth = useAuthStore();
const sending = ref(false);
const mfaDismissed = ref(false);

async function resend() {
  sending.value = true;
  try {
    await authApi.resendVerification();
    toast.success('Te enviamos un nuevo correo de verificación', `Revisa la bandeja de ${auth.user?.email}.`);
  } catch (e) {
    notifyError(e);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div v-if="(auth.user && !auth.emailVerified) || (auth.me?.mfaRecommended && !mfaDismissed)" class="space-y-px">
    <div v-if="auth.user && !auth.emailVerified" class="flex flex-wrap items-center gap-x-3 gap-y-2 bg-warning/10 px-4 py-2.5 text-sm sm:px-6">
      <MailWarning class="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
      <p class="min-w-[14rem] flex-1 text-fg">
        <span class="font-medium">Verifica tu correo.</span>
        <span class="text-fg-muted"> Algunas acciones, como invitar a tu equipo, lo requieren.</span>
      </p>
      <Button size="sm" variant="outline" :loading="sending" @click="resend">Reenviar correo</Button>
    </div>
    <div v-if="auth.me?.mfaRecommended && !mfaDismissed" class="flex flex-wrap items-center gap-x-3 gap-y-2 bg-primary/10 px-4 py-2.5 text-sm sm:px-6">
      <ShieldAlert class="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <p class="min-w-[14rem] flex-1 text-fg">
        <span class="font-medium">{{ auth.me?.mfaEnforced ? 'Activa la verificación en dos pasos.' : 'Protege tu cuenta.' }}</span>
        <span class="text-fg-muted"> Como {{ auth.role === 'OWNER' ? 'propietario' : 'administrador' }}, te recomendamos activar la verificación en dos pasos.</span>
      </p>
      <div class="flex gap-2">
        <Button size="sm" :to="{ name: 'profile', hash: '#seguridad' }">Activar ahora</Button>
        <Button v-if="!auth.me?.mfaEnforced" size="sm" variant="ghost" @click="mfaDismissed = true">Más tarde</Button>
      </div>
    </div>
  </div>
</template>
