# Contabilidad — Fase 1

Contabilidad para los planes **Pro** y **Distribuidor** (función de plan `accounting`): plan de cuentas
PUC, terceros, centros de costo, comprobantes con partida doble, periodos mensuales, contabilización
automática idempotente de ventas, recaudos, POS e inventario, e informes (diario, mayor, auxiliar por
tercero, balance de prueba, Excel y CSV). El API vive en `apps/api/src/accounting/*`; el núcleo
compartido (PUC semilla, nombres amigables, reglas por defecto, partida doble, DV, esquemas) en
`packages/shared/src/accounting.ts`.

> **Importante.** Las cuentas y reglas por defecto de este documento son una propuesta razonable para un
> comercio al por menor colombiano. **Un contador público debe validarlas** (y ajustarlas desde
> *Contabilidad → Avanzado → Reglas*) antes de usar la información para declarar impuestos o
> presentar estados financieros.

Dinero en **pesos enteros** (sin decimales ni flotantes). Los documentos electrónicos guardan centavos;
al contabilizarlos se redondean a pesos y el ingreso se calcula por diferencia para que el asiento
cuadre exacto.

## 1. Arquitectura

```
Eventos de dominio (order.status, order.created POS, payment.created, einvoice.status,
accounting.source desde POS/inventario/pagos)  ─▶  cola BullMQ `accounting` (job "process")
                                                         │                 ▲
                                    worker: AccountingWorkerExtension      │ barrido repetible
                                                         ▼                 │ (job "sweep", 10 min)
          AccountingPostingService.processSource(sourceType, sourceId, kind)
             1. INSERT … ON CONFLICT DO NOTHING en AccountingSourceLog (único por comercio+tipo+id+clase)
             2. SELECT … FOR UPDATE de esa fila (la 2.ª ejecución espera y ve el resultado)
             3. regla del evento → líneas → AccountingCoreService.createAndPost (misma transacción)
             4. bitácora POSTED / SKIPPED / PENDING (motivo legible + alerta)
```

- `accounting-core.service.ts`: partida doble, validación de cuentas/terceros/centros de costo,
  periodos (`FOR SHARE` al contabilizar, `FOR UPDATE` al cerrar/reabrir), consecutivo por tipo
  (`INSERT … ON CONFLICT DO UPDATE SET last = last + 1 RETURNING` dentro de la transacción: sin huecos
  ni duplicados), reversos y terceros (`INSERT … ON CONFLICT DO NOTHING`).
- `accounting-setup.service.ts`: configuración, asistente, plan de cuentas, terceros, centros de costo y
  reglas. `accounting-vouchers.service.ts`: comprobantes manuales, adjuntos y periodos.
  `accounting-posting.service.ts`: contabilización automática, barrido, retroactiva y pendientes.
  `accounting-reports.service.ts`: inicio (resumen amigable), informes, Excel y CSV.
- Base de datos (migración `20261205120000_accounting`, solo aditiva): `AccountingSettings`,
  `AccountingAccount`, `AccountingThirdParty`, `AccountingCostCenter`, `AccountingVoucher`,
  `AccountingEntry`, `AccountingCounter`, `AccountingPeriod`, `AccountingRule`, `AccountingSourceLog`.
  Todas con RLS `tenant_isolation` (FORCE) y registradas en `tenant-models.json`.
- Reglas en la base:
  - `AccountingEntry`: cada línea tiene **un solo** valor positivo (débito o crédito).
  - Un comprobante nace en `DRAFT`; al pasar a `POSTED` un trigger verifica Σdébitos = Σcréditos > 0
    contra sus líneas y que tenga número.
  - Comprobante `POSTED` **inmutable**: no se borra ni cambia; solo se puede marcar como reversado (una
    vez) y agregar adjuntos. Sus líneas no se agregan, cambian ni borran.
- La migración agrega `accounting` a los planes `PRO` y `DISTRIBUTOR` existentes
  (`plan-defaults.ts` también lo incluye para instalaciones nuevas).

## 2. Plan de cuentas (PUC)

Estructura del Decreto 2650 de 1993: clase (1 dígito), grupo (2), cuenta (4), subcuenta (6) y auxiliar
(8). **Solo las auxiliares reciben movimientos.** El asistente siembra `PUC_SEED` (clases 1 a 9 con los
grupos, cuentas y subcuentas que usa un comercio y las auxiliares de la contabilización automática).
El comercio crea auxiliares bajo cualquier subcuenta (código siguiente o uno de 8 dígitos propio),
renombra y desactiva; **nunca** borra una cuenta del PUC ni una con movimientos (409). Cada cuenta
tiene naturaleza (DEBIT/CREDIT), `requiresThirdParty` y `requiresCostCenter`.

Cada cuenta trae `friendlyName` (lenguaje sencillo); el panel muestra código y nombre técnico solo en
**Modo contador** (preferencia por usuario; por defecto encendido para ACCOUNTANT).

## 3. Cuentas por defecto de cada evento

| Evento | Débito | Crédito |
|---|---|---|
| **Venta en línea** (pedido entregado, o pagado y confirmado) | 13050501 Clientes (tercero) por el total menos retenciones; 13551501 / 13551701 / 13551801 retenciones que el cliente practicó (si la factura del pedido las trae) | 41359501 Venta de mercancías (base sin impuestos, por categoría si hay regla); 24080101 IVA generado; 24950501 INC por pagar; 41359502 Ingresos por domicilios |
| **Venta POS** | 11050502 Caja punto de venta (efectivo); banco/billetera según el medio (neto de comisión); 53051501 Comisiones (datáfono, etc.) | Igual que la venta en línea |
| **Costo de ventas** (kardex, costo promedio) | 61359501 Costo de mercancías vendidas (por categoría si hay regla) | 14350501 Mercancías para la venta |
| **Recaudo** (pago confirmado de un pedido en línea) | Caja/banco/billetera según el medio (neto); 53051501 comisión de pasarela/datáfono | 13050501 Clientes |
| **Anulación POS, devolución o cancelación** de una venta contabilizada | Reverso enlazado del comprobante de la venta (líneas invertidas) | — |
| **Reingreso del costo** (mercancía devuelta al inventario) | 14350501 Inventario | 61359501 Costo de ventas |
| **Nota crédito electrónica** que no es una anulación ya reversada | 41750501 Devoluciones en ventas (base); 24080101 IVA; 24950501 INC | 13050501 Clientes |
| **Factura electrónica sin pedido** (facturación directa) | 13050501 Clientes; retenciones 1355xx | 41359501; 24080101; 24950501 |
| **Apertura de caja** (base) | 11050502 Caja POS | 11050501 Caja general |
| **Ingreso a la caja** | 11050502 Caja POS | 11050501 Caja general |
| **Egreso de caja** (gasto) | 51959501 Gastos pagados desde la caja | 11050502 Caja POS |
| **Retiro a caja fuerte** | 11050501 Caja general | 11050502 Caja POS |
| **Cierre de caja (arqueo)** | 11050501 Caja general (contado); 53159501 Faltantes de caja | 11050502 Caja POS (esperado); 42505001 Sobrantes de caja |
| **Compra / entrada de mercancía** | 14350501 Inventario | 22050501 Proveedores nacionales (**provisional** hasta la fase 2), tercero del proveedor (NIT) o "terceros varios" |
| **Merma o ajuste negativo** | 53159502 Mermas y pérdidas de inventario | 14350501 Inventario |
| **Ajuste positivo** | 14350501 Inventario | 42505002 Sobrantes de inventario |

Medios de pago (regla *Recaudo → Dónde entra el dinero*, por medio): efectivo y contraentrega →
11050501 Caja general (en el POS el efectivo va a 11050502); datáfono, transferencia, Bre-B y pago en
línea (Wompi) → 11100501 (primer banco del asistente); Nequi y Daviplata → 11200501 (billetera con ese
nombre, o la primera billetera, o el primer banco).

Decisiones que el contador debe revisar:
- **INC** en 249505 / 24950501 (grupo 2495 "Otros" de impuestos por pagar). Se eligió 2495 y no 2436
  porque 2436 es "Retención en la fuente"; muchos comercios usan 2464 o una subcuenta propia.
- **Comisiones** en 530515 "Comisiones" (en el PUC 530520 es "Intereses").
- **Faltantes de caja y mermas** en 531595 "Otros" (gastos extraordinarios); hay quien prefiere 5195
  o costo de ventas para mermas normales.
- **Sobrantes** en 425050 "Reintegro de otros costos y gastos".
- **Inventario** en 143505 (subcuenta de uso común; el PUC no define subcuentas para 1435).
- **Billeteras** (Nequi, Daviplata) como cuentas de ahorro en 112005.
- **Proveedores** en 220505 como cuenta por pagar **provisional**: la fase 2 (compras) la detallará.
- Las retenciones que te practican se toman de la factura electrónica del pedido (si cubre un solo
  pedido). Las ventas POS no traen retenciones.

## 4. Contabilización automática

- **Idempotente**: `AccountingSourceLog` único por (comercio, `sourceType`, `sourceId`, `kind`). Los
  reintentos y ejecuciones en paralelo producen **un solo** comprobante.
- **Clases por documento de origen**: `ORDER` (SALE, COST, REVERSAL, COST_REVERSAL), `PAYMENT`
  (RECEIPT), `EDOC` (SALE, CREDIT_NOTE), `CASH_SESSION` (OPEN, CLOSE), `CASH_MOVEMENT` (MOVEMENT),
  `STOCK_ENTRY` (PURCHASE), `STOCK_ADJUSTMENT` (ADJUSTMENT).
- **No listo** (no se registra): pedido aún no pagado/entregado, documento aún no aceptado, turno
  abierto (cierre), documento anterior a la fecha de inicio. El barrido lo vuelve a intentar.
- **Omitido** (`SKIPPED` con motivo): pagos de ventas POS (ya están en la venta), devoluciones de caja
  de anulaciones (ya están en el reverso), facturas de pedidos (las contabiliza el pedido), notas
  crédito de ventas ya reversadas, productos sin costo, turnos sin efectivo.
- **Pendiente** (`PENDING`): falta una regla/cuenta o está inactiva, el mes está cerrado o hubo un
  error interno. Queda con un motivo legible, genera la alerta `accounting.posting_pending` y se
  reintenta desde *Pendientes* (`POST /pending/:id/retry`) o en el barrido (hasta 50 intentos).
- **Productores**: eventos de dominio existentes (`order.status`, `order.created` del POS,
  `payment.created`, `einvoice.status` ACCEPTED) y el evento `accounting.source` que emiten la apertura,
  movimientos y cierre de caja, la anulación POS, la confirmación de pagos, las entradas y los ajustes
  de inventario. Solo encolan si el comercio tiene el plan y configuró la contabilidad.
- **Barrido**: trabajo repetible `sweep` en la cola `accounting` cada 10 minutos (últimos 7 días + los
  pendientes).
- **Retroactiva**: `POST /api/accounting/backfill {from}` encola un trabajo por documento desde la
  fecha (si es anterior a la fecha de inicio, la mueve). Por consola:
  `node dist/src/accounting/backfill.cli.js <merchantId> <AAAA-MM-DD>` (síncrono, idempotente).
- **Comisiones** por medio de pago en la configuración (`fees: [{method, pct, fixed}]`, `pct` con hasta
  dos decimales): comisión = redondeo(monto × pct %) + fijo. No aplica a efectivo.

## 5. Terceros, centros de costo y periodos

- **Terceros**: únicos por comercio + tipo + número de documento; DV calculado en el servidor (módulo 11
  DIAN) para NIT. Se crean desde los clientes con documento o datos fiscales (`CustomerFiscal`) en el
  asistente y en la retroactiva (los documentos están cifrados, por eso la importación es en código y
  no en la migración SQL), y al vuelo cuando un asiento los necesita. Sin documento: "Consumidor final /
  terceros varios" (CC 222222222222).
- **Centros de costo**: uno por sede al configurar; los asientos automáticos usan el de la sede.
- **Periodos** mensuales (sin fila = abierto). No se contabiliza en un mes cerrado (409 `PERIOD_CLOSED`:
  "Este mes ya está cerrado. Pídele a tu contador que lo reabra si necesitas corregir algo."). Cerrar:
  OWNER, ADMIN o ACCOUNTANT (sin borradores en el mes). Reabrir: OWNER o ACCOUNTANT con motivo. Ambos
  se auditan.

## 6. Roles y auditoría

Lectura: OWNER, ADMIN, ACCOUNTANT, READONLY. Escritura: OWNER, ADMIN, ACCOUNTANT. CASHIER, SELLER,
WAREHOUSE y CHAT_AGENT no tienen acceso. READONLY solo puede cambiar su preferencia de Modo contador.
Se auditan: asistente y configuración, cuentas, terceros, centros de costo, comprobantes manuales
(crear, editar, contabilizar, eliminar borrador, adjuntar), reversos, cierres y reaperturas, cambios de
reglas, reintentos de pendientes y retroactiva.

## 7. Informes y exportación

- Libro diario, mayor por cuenta (saldo inicial, movimientos, saldo final; una cuenta no auxiliar
  agrupa sus auxiliares), auxiliar por tercero y balance de prueba por mes (filtro por centro de costo;
  filas de auxiliares con su agregación por subcuenta, cuenta, grupo y clase; Σdébitos = Σcréditos).
  Saldo inicial = todos los movimientos anteriores (no hay asiento de cierre anual en la fase 1).
- `&format=xlsx` en cada informe (Excel con el sanitizador de fórmulas).
- CSV genérico importable `GET /api/accounting/export/vouchers.csv?from=&to=` (UTF-8 con BOM, CRLF), una
  fila por línea de comprobante contabilizado:

| Columna | Contenido |
|---|---|
| `fecha` | Fecha del comprobante (AAAA-MM-DD) |
| `comprobante` | Tipo y número (p. ej. `V-000012`; prefijos V, RC, CE, AJ, AP, NC) |
| `cuenta` | Código PUC de la auxiliar |
| `tercero` | Número de documento del tercero (sin DV) |
| `centro_costo` | Código del centro de costo |
| `debito` / `credito` | Pesos enteros |
| `detalle` | Descripción de la línea (o del comprobante) |

## 8. Pruebas

`apps/api/test/phase16-accounting.e2e.ts` (partida doble, asientos de cada evento, idempotencia y
concurrencia, periodo cerrado y reapertura, consecutivos en paralelo, multi-tenant, plan y roles,
balance de prueba, CSV) y `packages/shared/src/accounting.test.ts`.
