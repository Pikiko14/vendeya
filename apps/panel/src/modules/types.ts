import type { PlanFeature, Role } from '@vendeya/shared';
import type { Component } from 'vue';
import type { RouteLocationRaw, RouteRecordRaw } from 'vue-router';

/** Entrada de navegación (sidebar, barra inferior y paleta de comandos). */
export interface NavItem {
  id: string;
  label: string;
  to: RouteLocationRaw;
  icon: Component;
  /** Orden en el sidebar (menor primero). */
  order: number;
  /** Grupo del sidebar: 'main' (operación) o 'admin' (configuración). */
  group?: 'main' | 'admin';
  roles?: Role[];
  /** Si la función no está en el plan, se muestra con candado. */
  feature?: PlanFeature;
  /** Aparece en la barra inferior del celular (si no, va en "Más"). */
  mobile?: boolean;
  /** Solo para administradores de plataforma. */
  platformAdmin?: boolean;
  /** Oculto en el sidebar (p. ej. Perfil, que ya está en el menú de usuario). */
  hideInSidebar?: boolean;
  /** Atajo de teclado "g + tecla". */
  shortcut?: string;
  /** Palabras clave extra para la búsqueda global. */
  keywords?: string[];
}

/** Acción rápida para la paleta de comandos (además de la navegación). */
export interface CommandAction {
  id: string;
  label: string;
  icon: Component;
  roles?: Role[];
  keywords?: string[];
  to?: RouteLocationRaw;
  run?: () => void | Promise<void>;
}

/** Un módulo del panel: aporta rutas, navegación y comandos. */
export interface PanelModule {
  name: string;
  routes: RouteRecordRaw[];
  nav?: NavItem[];
  commands?: CommandAction[];
}
