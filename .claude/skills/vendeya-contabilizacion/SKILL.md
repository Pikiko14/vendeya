---
name: vendeya-contabilizacion
description: Cómo agregar o cambiar la contabilización automática de un evento en VendeYa (ventas, POS, compras, gastos, pagos, ajustes, impuestos) con partida doble, idempotencia por documento de origen, reglas configurables y reverso en lugar de edición. Úsalo cuando un cambio deba reflejarse en la contabilidad.
---

# Contabilización automática en VendeYa

Código en `apps/api/src/accounting/` (posting, reglas, reportes, configuración) y cálculos compartidos en
`packages/shared/src/accounting.ts`. Documentación de cuentas por defecto: `docs/contabilidad.md`.

## Principios
1. **Partida doble**: cada comprobante cuadra (débitos = créditos), validado en el backend.
2. **Idempotencia por origen**: un evento (`sourceType` + `sourceId` + `sourceKind`) genera un solo comprobante;
   los reintentos no duplican. Los reversos usan su propio `sourceKind` (por ejemplo `REVERSAL`, `COST_REVERSAL`).
3. **Inmutable**: un comprobante contabilizado nunca se edita; se reversa con otro. Reclasificaciones = reverso +
   asiento nuevo, solo en periodos abiertos, con auditoría.
4. **Periodos**: no se contabiliza en un periodo cerrado; si el evento llega tarde, queda "pendiente" con alerta.
5. **Reglas configurables** (evento → cuentas) con valores por defecto del PUC; si falta una regla, el evento queda
   en "Pendientes por contabilizar", nunca se pierde.
6. **Práctica común NIIF Pymes por defecto** (por ejemplo: diferencias de conteo y mermas contra costo de ventas;
   saldos iniciales contra 37050502). La alternativa aceptada queda como regla que el contador puede elegir.
7. Montos en enteros; IVA separado de los ingresos; terceros y centros de costo cuando la cuenta los exige.

## Pasos para un evento nuevo
1. Diseña con el agente `vendeya-contable`: cuentas débito y crédito, ejemplo numérico que cuadra, reverso.
2. Agrega la regla por defecto (semilla y actualización automática idempotente para comercios existentes, sin
   tocar las reglas que el contador ya cambió).
3. Emite el evento desde el dominio y contabilízalo en cola (worker), con la llave de idempotencia.
4. Refleja el efecto en el resumen amigable del Inicio de Contabilidad si cambia lo que ve el tendero.
5. Tests e2e: cuadre, idempotencia (reintento), reverso, periodo cerrado, regla faltante y multi-tenant.
6. Actualiza `docs/contabilidad.md` con las cuentas nuevas y marca lo que debe validar el contador.
