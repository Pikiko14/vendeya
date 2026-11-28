import type { Role } from '@vendeya/shared';
import { Building2, CreditCard, Gem, History, MapPin, MessageCircle, SlidersHorizontal, Truck, Users } from 'lucide-vue-next';
import type { Component } from 'vue';

export interface SettingsSection {
  name: string;
  path: string;
  label: string;
  description: string;
  icon: Component;
  roles?: Role[];
  keywords?: string[];
}

/** Secciones de Configuración (sub-navegación y búsqueda global). */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  { name: 'settings-business', path: 'negocio', label: 'Negocio', description: 'Datos del negocio y contacto', icon: Building2, keywords: ['nit', 'cedula', 'empresa'] },
  { name: 'settings-locations', path: 'sedes', label: 'Sedes', description: 'Sedes, bodegas, horarios y cierres', icon: MapPin, keywords: ['horario', 'bodega', 'festivos', 'mapa'] },
  { name: 'settings-zones', path: 'zonas', label: 'Zonas de entrega', description: 'Barrios o radio, costos y tiempos', icon: Truck, keywords: ['domicilios', 'envios', 'barrios'] },
  { name: 'settings-payments', path: 'pagos', label: 'Métodos de pago', description: 'Nequi, Daviplata, Bre-B y pasarela', icon: CreditCard, keywords: ['nequi', 'daviplata', 'wompi', 'epayco', 'pasarela'] },
  { name: 'settings-whatsapp', path: 'whatsapp', label: 'WhatsApp', description: 'Números, plantillas y consumo', icon: MessageCircle, keywords: ['qr', 'cloud api', 'meta', 'plantillas', 'baileys'] },
  { name: 'settings-team', path: 'equipo', label: 'Equipo', description: 'Usuarios, roles e invitaciones', icon: Users, keywords: ['usuarios', 'roles', 'invitar'] },
  { name: 'settings-preferences', path: 'ajustes', label: 'Ajustes', description: 'Reservas, inventario y atención', icon: SlidersHorizontal, keywords: ['reservas', 'sla', 'retencion'] },
  { name: 'settings-audit', path: 'auditoria', label: 'Auditoría', description: 'Registro de acciones sensibles', icon: History, keywords: ['logs', 'historial', 'registro'] },
  { name: 'settings-plan', path: 'plan', label: 'Plan', description: 'Tu plan, límites y mejoras', icon: Gem, keywords: ['suscripcion', 'mejorar', 'precio'] },
];
