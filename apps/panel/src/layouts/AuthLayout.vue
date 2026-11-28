<script setup lang="ts">
import { MessageCircle, Package, ShieldCheck, Store } from 'lucide-vue-next';
import Logo from '@/components/Logo.vue';
import ThemeToggle from '@/components/ThemeToggle.vue';

const highlights = [
  { icon: Store, title: 'Tu catálogo con tu marca', text: 'Una tienda en línea que se ve premium, sin saber diseñar.' },
  { icon: MessageCircle, title: 'Vende por WhatsApp', text: 'Bot de ventas y bandeja unificada para todo tu equipo.' },
  { icon: Package, title: 'Inventario por sede', text: 'Stock en tiempo real, traslados, conteos y kardex.' },
  { icon: ShieldCheck, title: 'Seguro desde el día uno', text: 'Datos protegidos según la Ley 1581 de 2012.' },
];
</script>

<template>
  <div class="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,560px)]">
    <aside class="relative hidden overflow-hidden bg-slate-950 p-12 text-white lg:flex lg:flex-col">
      <div class="pointer-events-none absolute -left-40 -top-40 h-[520px] w-[520px] rounded-full bg-indigo-600/30 blur-3xl" />
      <div class="pointer-events-none absolute -bottom-48 right-0 h-[420px] w-[420px] rounded-full bg-amber-500/20 blur-3xl" />
      <div class="relative flex items-center gap-2">
        <svg viewBox="0 0 32 32" class="h-8 w-8" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#6366f1" />
          <path d="M9 10l7 13 7-13" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span class="text-lg font-semibold tracking-tight">VendeYa</span>
      </div>
      <div class="relative my-auto max-w-lg">
        <h1 class="text-4xl font-semibold leading-tight tracking-tight">Vende más, por todos tus canales, desde un solo lugar.</h1>
        <p class="mt-4 text-base text-slate-300">La plataforma para comercios colombianos: catálogo, inventario, pedidos y WhatsApp.</p>
        <ul class="mt-10 grid gap-5">
          <li v-for="h in highlights" :key="h.title" class="flex gap-3">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10"><component :is="h.icon" class="h-4 w-4" /></span>
            <span>
              <span class="block font-medium">{{ h.title }}</span>
              <span class="block text-sm text-slate-400">{{ h.text }}</span>
            </span>
          </li>
        </ul>
      </div>
      <p class="relative text-xs text-slate-500">© {{ new Date().getFullYear() }} VendeYa · Hecho en Colombia</p>
    </aside>
    <main class="flex min-h-dvh flex-col bg-surface">
      <div class="flex items-center justify-between px-6 py-5">
        <RouterLink to="/" class="lg:invisible" aria-label="VendeYa, inicio"><Logo /></RouterLink>
        <ThemeToggle />
      </div>
      <div class="flex flex-1 items-start justify-center px-6 pb-12 pt-4 sm:items-center">
        <div class="w-full max-w-sm">
          <slot />
        </div>
      </div>
    </main>
  </div>
</template>
