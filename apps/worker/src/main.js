/**
 * Worker NestJS standalone (sin HTTP público): consumidores de colas BullMQ (eventos de
 * wa-gateway, webhooks de Meta, campañas) y cron (reservas vencidas, conciliación nocturna,
 * retención, reportes diarios, créditos de IA). Reutiliza los módulos compilados del API para
 * aplicar exactamente las mismas reglas de negocio, tenant y seguridad.
 */
const { bootstrapWorker } = require('@vendeya/api/dist/src/worker.main.js');

bootstrapWorker().catch((err) => {
  console.error('No se pudo iniciar el worker:', err && err.message);
  process.exit(1);
});
