import type { Guide } from '../search';
import { CATALOGO_GUIDES } from './catalogo';
import { CONFIGURACION_GUIDES } from './configuracion';
import { CONTABILIDAD_GUIDES } from './contabilidad';
import { FACTURACION_GUIDES } from './facturacion';
import { INVENTARIO_GUIDES } from './inventario';
import { VENTAS_GUIDES } from './ventas';
import { WHATSAPP_GUIDES } from './whatsapp';

/** Guías de cada acción, una por tarea ("Cómo hacer un traslado entre sedes"), agrupadas por módulo. */
export const MODULE_GUIDES: Guide[] = [
  ...VENTAS_GUIDES,
  ...CATALOGO_GUIDES,
  ...WHATSAPP_GUIDES,
  ...INVENTARIO_GUIDES,
  ...FACTURACION_GUIDES,
  ...CONTABILIDAD_GUIDES,
  ...CONFIGURACION_GUIDES,
];
