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
| **Cierre de caja (arqueo)** | 11050501 Caja general (contado); faltante a **53159501 Faltantes de caja** (gasto, por defecto) o a **13659501 Faltantes de caja por cobrar a cajeros** (1365 cuentas por cobrar a trabajadores) si en Avanzado se elige «Lo debe reponer el cajero» | 11050502 Caja POS (esperado); 42505001 Sobrantes de caja (4250 recuperaciones) |
| **Entrada de mercancía sin factura** (fase 1) | 14350501 Inventario | 22050501 Proveedores nacionales, tercero del proveedor (NIT) o "terceros varios". Se puede convertir en factura de compra (fase 2) |
| **Faltante de inventario** (conteo o ajuste negativo) | 61359501 Costo de mercancías vendidas (regla *loss*) | 14350501 Inventario |
| **Merma** (mercancía dañada o vencida) | 61359501 Costo de mercancías vendidas (regla *waste*) | 14350501 Inventario |
| **Sobrante de inventario** (conteo o ajuste positivo) | 14350501 Inventario | 61359501 Costo de mercancías vendidas (regla *gain*) |
| **Inventario inicial** (ajuste tipo «Inventario inicial», comprobante de **apertura** `AP`) | 14350501 Inventario (cantidad × costo por unidad) | 37050502 Saldos iniciales (patrimonio) |

Medios de pago (regla *Recaudo → Dónde entra el dinero*, por medio): efectivo y contraentrega →
11050501 Caja general (en el POS el efectivo va a 11050502); datáfono, transferencia, Bre-B y pago en
línea (Wompi) → 11100501 (primer banco del asistente); Nequi y Daviplata → 11200501 (billetera con ese
nombre, o la primera billetera, o el primer banco).

Decisiones que el contador debe revisar:
- **INC** en 249505 / 24950501 (grupo 2495 "Otros" de impuestos por pagar). Se eligió 2495 y no 2436
  porque 2436 es "Retención en la fuente"; muchos comercios usan 2464 o una subcuenta propia.
- **Comisiones** en 530515 "Comisiones" (en el PUC 530520 es "Intereses").
- **Ajustes de inventario contra el costo de ventas** (práctica más común con NIIF para Pymes): el
  ajuste corrige lo que costó la mercancía. El sobrante disminuye el costo y el faltante o la merma
  normal lo aumentan. Si el contador prefiere el tratamiento anterior, se cambia en *Avanzado →
  Reglas* (evento «Ajustes y mermas de inventario»): sobrantes → 42505002 (4250 Recuperaciones);
  faltantes o mermas anormales → 51959502 (5195 Diversos) o 53159502 (5315 Gastos extraordinarios).
- **Faltantes de caja** en 531595 "Otros" (53159501) por defecto; alternativa común: cuenta por cobrar
  al cajero en 136595 (13659501), con el nombre del cajero en el detalle de la línea (sin tercero: los
  usuarios no tienen documento registrado; el contador puede asignarlo).
- **Sobrantes de caja** en 425050 "Reintegro de otros costos y gastos" (42505001).
- **Saldos iniciales** en 37050502 (bajo 370505 "Utilidades acumuladas", patrimonio). Es la
  contrapartida más usada para cargar los saldos con los que el comercio empieza; no pasa por el estado
  de resultados. Algunos contadores prefieren 3105/3115 (capital o aportes): se cambia en la regla
  «Inventario inicial → Saldos iniciales».
- **Inventario** en 143505 (subcuenta de uso común; el PUC no define subcuentas para 1435).
- **Billeteras** (Nequi, Daviplata) como cuentas de ahorro en 112005.
- **Proveedores** en 220505 (22050501 «Proveedores nacionales»; desde la fase 2 ya no es provisional).
- Las retenciones que te practican se toman de la factura electrónica del pedido (si cubre un solo
  pedido). Las ventas POS no traen retenciones.

### Por qué un conteo no es una «ganancia» (explicación sencilla)

Si en un conteo aparecen 3 camisetas que costaron $18.000 y que el sistema no tenía, no ganaste
$18.000: esa mercancía ya la habías pagado y su costo se había cargado de más. Por eso el sobrante
**baja tu costo de ventas** $18.000. Al revés, si falta mercancía o se daña, **tu costo sube**. En el
resumen se ven en la línea «Mercancía de más en conteos» o «Mercancía faltante o dañada», dentro de la
ganancia de tus ventas, y no en «Otros ingresos y gastos».

### Actualización de comercios existentes (versión de reglas)

`AccountingSettings.defaultsVersion` guarda la versión de cuentas y reglas por defecto
(`ACCOUNTING_DEFAULTS_VERSION`, hoy 3). La primera vez que se contabiliza algo después de actualizar,
`AccountingSetupService.upgradeDefaults()` (una sola vez, auditado como `accounting.defaults_upgrade`):
crea las cuentas nuevas de la semilla (1365…, 37050502, 51959502), agrega las reglas de papeles nuevos
(`waste`, `shortageEmployee`, inventario inicial) y mueve las reglas base de sobrantes (42505002) y
faltantes (53159502) a 61359501 **solo si siguen en la cuenta por defecto anterior**: si el contador
las cambió, se respetan. **Los comprobantes ya contabilizados no cambian**; para aplicar las reglas
nuevas a un mes abierto se usa la reclasificación.

### Reclasificar ajustes de inventario (Avanzado)

`POST /api/accounting/reclassify-adjustments {period: "AAAA-MM"}` (propietario o contador). Para cada
ajuste de inventario contabilizado del mes cuyas cuentas no coinciden con las reglas actuales:
**reversa** el comprobante original (enlazado, con el motivo «Reclasificación con las reglas
actuales») y contabiliza uno **nuevo** con las cuentas de hoy; nunca edita. Es idempotente (los que
ya coinciden no se tocan), queda auditado (`accounting.reclassify_adjustments`) y un mes cerrado
responde 409 con el mensaje de mes cerrado.

### Cierre de caja con diferencia

El POS pide confirmar en lenguaje sencillo cualquier faltante o sobrante, exige una confirmación
explícita si el efectivo contado es $0 y, por encima del umbral (por defecto $50.000), PIN de
supervisor y motivo (ver `docs/pos.md`). El tratamiento contable del faltante se elige en
*Avanzado → Reglas → Faltantes de caja* (`PATCH /settings {cashShortageTreatment: EXPENSE|EMPLOYEE}`).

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

- **Inicio (resumen del mes)**: «Cuánto vendiste» muestra el total **con IVA** (lo que recibiste,
  cuadra con la lista de pedidos: ventas sin IVA de 41 + IVA generado 240801 + INC 249505) y debajo
  cuánto es IVA y cuánto son las ventas sin IVA. «Ganancia de tus ventas» = ventas sin IVA − costo de
  lo vendido (clases 6 y 7, ya con los ajustes de inventario, que se muestran aparte). «Otros ingresos
  y gastos» lista cada cuenta de 42 y 5 con su enlace al mayor del mes. Ganancia del mes = ganancia de
  tus ventas + otros ingresos − otros gastos.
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

`apps/api/test/phase18-accounting-niif.e2e.ts` (ajustes, mermas e inventario inicial, faltantes de
caja a gasto y al cajero, resumen con y sin IVA, actualización de reglas y reclasificación
idempotente), `apps/api/test/phase16-accounting.e2e.ts` (partida doble, asientos de cada evento, idempotencia y
concurrencia, periodo cerrado y reapertura, consecutivos en paralelo, multi-tenant, plan y roles,
balance de prueba, CSV) y `packages/shared/src/accounting.test.ts`.


---

# Fase 2 — Compras y gastos

Compras a proveedores, gastos, notas crédito de proveedor, cuentas por pagar, pagos (comprobante de
egreso), antigüedad de saldos y caja menor. Misma función de plan `accounting`. API en
`apps/api/src/purchases/*` (Swagger: `purchases`), asientos en
`apps/api/src/accounting/accounting-purchases.plans.ts`, núcleo compartido (categorías, conceptos de
retención, cálculo con enteros, esquemas) en `packages/shared/src/purchases.ts`. Migración
`20261212110000_purchases` (aditiva, RLS `tenant_isolation` FORCE en todas las tablas nuevas):
`PurchaseSettings`, `PurchaseInvoice` (+ líneas), `PurchaseCreditNote` (+ líneas), `SupplierPayment`
(+ `SupplierPaymentAllocation`), `SupplierProductCode`, `PettyCashFund`, `PettyCashMovement`, y la columna
`FiscalYearParams.withholdingConcepts`.

> **Para el contador.** Las cuentas, conceptos, bases y tarifas de esta sección son una propuesta
> razonable **por validar**. Las cuentas se cambian en *Contabilidad → Avanzado → Reglas* (eventos
> «Compra de mercancía», «Gastos», «Retenciones que practicas» y «Caja menor»); las de cada categoría de
> gasto también en *Compras → Configuración*.

## Roles
Registran y pagan: OWNER, ADMIN, ACCOUNTANT. Consultan: además READONLY. WAREHOUSE ve las compras de sus
sedes **sin costos** y confirma la recepción (`POST /api/purchases/invoices/:id/receive`); no paga ni ve
cuentas por pagar. Caja menor: el responsable del fondo (cualquier rol, incluido cajero o vendedor)
registra gastos, adjunta soportes y hace el arqueo; el reembolso lo hacen OWNER, ADMIN o ACCOUNTANT.
Se auditan: configuración, compras, gastos, conversiones, recepciones, anulaciones, notas crédito,
adjuntos, pagos y sus anulaciones, y cada operación de caja menor.

## Cuentas por defecto nuevas (semilla del PUC)

| Código | Nombre | Uso |
|---|---|---|
| 1465 · 146505 · **14650501** | Mercancías en tránsito | Compra registrada con la mercancía por recibir |
| 2365 · 236515 · **23651501** | Retención en la fuente por honorarios | Retención practicada |
| 236525 · **23652501** | Retención en la fuente por servicios | Servicios, hoteles y restaurantes |
| **23652502** | Retención en la fuente por transporte de carga | Fletes (bajo 236525) |
| 236530 · **23653001** | Retención en la fuente por arrendamientos | Arriendos |
| 236540 · 23654001 (ya existía) | Retención en la fuente por compras | Compras |
| 2367 · 236701 · **23670101** | ReteIVA practicado por pagar | 15 % del IVA |
| 2368 · 236801 · **23680101** | ReteICA practicado por pagar | Tarifa por mil del comercio |
| 5110 · 511095 · **51109501** | Honorarios | Gasto «Honorarios» |
| 513595 · **51359501** | Servicios públicos | Gasto «Servicios públicos» |
| 5145 · 514510 · **51451001** | Mantenimiento y reparaciones del local | Gasto «Mantenimiento» |
| 519525 · **51952501** | Elementos de aseo y cafetería | Gasto «Aseo» |
| 519530 · **51953001** | Útiles, papelería y fotocopias | Gasto «Papelería» |
| **51959599** | Otros gastos diversos | Gasto «Otros» |
| 523560 · **52356001** | Publicidad, propaganda y promoción | Gasto «Publicidad» |
| 22050501 | Proveedores nacionales (se quitó «provisional») | Lo que debes a proveedores |

Categorías de gasto → cuenta: Arriendo 51201001 · Servicios públicos 51359501 · Internet y teléfono
51353501 · Publicidad 52356001 · Transporte 52355001 · Mantenimiento 51451001 · Honorarios 51109501 ·
Papelería 51953001 · Aseo 51952501 · Otros 51959599. Gastos a crédito: 23359501 Costos y gastos por pagar.
Caja menor: una auxiliar por fondo bajo 110510 (el primero usa 11051001; los siguientes 11051002…).

## Asientos

| Evento | Débito | Crédito |
|---|---|---|
| **Factura de compra** (nota `NC`) | 14350501 Inventario (mercancía, costo sin IVA descontable) o la cuenta del gasto (líneas libres); 24080201 IVA descontable | Retenciones practicadas (2365xx por concepto, 23670101, 23680101); 22050501 Proveedores (tercero = proveedor) |
| **Compra con mercancía por recibir** | 14650501 Mercancía en tránsito (en vez de 1435) | Igual |
| **Recepción de esa mercancía** | 14350501 Inventario | 14650501 Mercancía en tránsito |
| **Gasto pagado** (egreso `CE`) | Cuenta de la categoría; 24080201 IVA | Retenciones; caja/banco/billetera de donde salió |
| **Gasto a crédito** (nota) | Cuenta de la categoría; 24080201 IVA | Retenciones; 23359501 Gastos por pagar |
| **Nota crédito / devolución a proveedor** (nota) | 22050501 (o 23359501) lo que dejas de deber; retenciones reversadas (proporcionales) | 14350501 Inventario o cuenta del gasto; 24080201 IVA |
| **Pago a proveedor** (egreso `CE`) | 22050501 / 23359501 por cada factura pagada | Caja, banco o billetera (la elegida o la del medio en las reglas de recaudo; efectivo → 11050501) |
| **Anulación** de compra o de pago | Reverso enlazado del comprobante | — |
| **Constitución y reembolso de caja menor** (egreso `CE`) | 110510xx Caja menor | Banco o caja general (regla «Caja menor → De dónde sale», por defecto 11100501) |
| **Legalización de caja menor** (nota) | Cuentas de los gastos (e IVA descontable) | 110510xx Caja menor |
| **Arqueo de caja menor** (ajuste `AJ`) | Faltante 53159501 / Caja menor | Caja menor / Sobrante 42505001 |

- IVA: descontable si el comercio es responsable de IVA (*Compras → Configuración*, por defecto sí); si
  no, suma al costo de la mercancía o al gasto. El INC nunca es descontable.
- Costo para el kardex: base neta de descuento + impuesto no descontable, dividido por unidades (costo
  promedio ponderado del motor de stock). La devolución al proveedor sale del inventario al costo promedio
  del kardex y el asiento acredita el valor de compra devuelto (puede quedar una diferencia pequeña si el
  costo promedio cambió; se corrige con un conteo o ajuste).
- Las entradas de inventario que crea una compra **no** se contabilizan aparte (`STOCK_ENTRY` → SKIPPED
  «Entrada creada por una factura de compra»).
- **Entradas de la fase 1** (contra la cuenta por pagar genérica): `POST /api/purchases/invoices/from-entry/:entryId`
  crea la factura sin mover inventario, **reversa** el asiento de la entrada (`ENTRY_REVERSAL`) y
  contabiliza la compra completa (IVA, retenciones, proveedor); nunca edita comprobantes. El inicio
  contable muestra el pendiente «entradas de mercancía sin factura» con el botón para convertirlas
  (`GET /api/purchases/unlinked-entries`).
- Idempotente con `AccountingSourceLog`: `PURCHASE_INVOICE` (PURCHASE, RECEPTION, ENTRY_REVERSAL, VOID,
  RECEPTION_VOID), `PURCHASE_CREDIT_NOTE` (CREDIT_NOTE), `SUPPLIER_PAYMENT` (PAYMENT, VOID) y `PETTY_CASH`
  (OPEN, LEGALIZE, REPLENISH, COUNT). Entran al barrido de 10 minutos y a la retroactiva.

## Retenciones que practicas (por validar)

Se sugieren solas y se pueden cambiar en cada compra (o enviar `withholdings: []`). Configuración del
comercio: agente de retención en la fuente (por defecto **no**), practica ReteIVA (por defecto no) y
tarifa de ReteICA por mil (por defecto 0). Reglas: no se retiene a autorretenedores (O-15) ni al Régimen
Simple (O-47 / `SIMPLE`); por concepto solo si la base del concepto alcanza la base mínima en UVT del año;
ReteIVA (tarifa de `FiscalYearParams`, 15 %) solo a proveedores responsables de IVA y sobre el IVA de los
conceptos que alcanzan la base; ReteICA sobre la base sin IVA. Enteros con redondeo al peso (mitad hacia
arriba). Conceptos por año en `FiscalYearParams.withholdingConcepts` (vacío = semilla del código):

| Concepto | Cuenta | 2025 base · tarifa | 2026 base · tarifa |
|---|---|---|---|
| Compras | 23654001 | 27 UVT · 2,5 % | 10 UVT · 2,5 % |
| Servicios en general | 23652501 | 4 UVT · 4 % (natural 6 %) | 2 UVT · 4 % (natural 6 %) |
| Honorarios | 23651501 | sin base · 11 % (natural 10 %) | igual |
| Arrendamiento de inmuebles | 23653001 | 27 UVT · 3,5 % | 10 UVT · 3,5 % |
| Transporte de carga | 23652502 | 4 UVT · 1 % | 2 UVT · 1 % |
| Hoteles y restaurantes | 23652501 | 4 UVT · 3,5 % | 2 UVT · 3,5 % |

Las bases 2026 siguen el Decreto 0572 de 2025 para compras y servicios; **confirmar** tarifas, bases y la
tarifa de no declarantes con la norma vigente antes de producción. Pendiente de criterio del contador:
ReteIVA entre grandes contribuyentes y otras responsabilidades especiales del proveedor.

## Cuentas por pagar, alertas y resumen
- Saldo por factura = lo que debes (total − retenciones) − pagos − notas crédito. «Por vencer» = próximos
  7 días; «vencidas» = vencimiento pasado (por defecto vence 30 días después de la factura).
- Antigüedad por días de vencida: por vencer, 0–30 (incluye lo que vence hoy), 31–60, 61–90, más de 90
  (JSON y Excel con el sanitizador de fórmulas).
- Alerta `purchases.payables_due` una vez al día por comercio en el barrido contable.
- Inicio contable (`GET /api/accounting/summary`): `spent` y `spentBreakdown` — **lo que gastaste en el
  mes**: gastos registrados + líneas de servicio/gasto de facturas de compra + gastos de caja menor, con
  IVA, por fecha del documento (no incluye la mercancía para vender ni descuenta notas crédito);
  `payablesDetail { total, dueThisWeek, overdue, link }`; pendientes «Tienes $X por pagar a proveedores que
  vence esta semana», «vencido con proveedores» y «entradas sin factura». `payables` (saldo contable del
  grupo 22) se mantiene.

## Decisiones
- Comprobantes: compras, notas crédito y legalización como nota (`NC`); gastos pagados, pagos y caja
  menor como egreso (`CE`); arqueo como ajuste (`AJ`). No se agregó un tipo de comprobante nuevo.
- Gastos a crédito en 2335 (costos y gastos por pagar); facturas de compra (mercancía o servicios) en 2205.
- Una compra con pagos o notas crédito no se anula (se anulan antes los pagos o se usa nota crédito); una
  compra convertida desde una entrada no se anula. Una nota crédito no puede superar el saldo por pagar.
- Caja menor de fondo fijo: los gastos se contabilizan al reembolsar (legalización) y el reembolso repone
  el fondo; el arqueo deja el saldo en lo contado.
- La lectura de recibos con IA (`POST /api/purchases/expenses/ai-draft`) solo existe con la función `ai`
  del plan, consume créditos y devuelve un borrador; nunca registra ni contabiliza.
- Equivalencias proveedor → producto (`SupplierProductCode`) se guardan al registrar líneas de mercancía
  con `supplierCode`/`barcode`; las lee la recepción de factura electrónica (`docs/facturacion.md`).
- Al registrar una compra con `receivedDocumentId` se emite `einvoice.received.linked`;
  `suggestSupportDocument` indica proveedor persona natural no responsable de IVA y sin CUFE.
- Versión de reglas 3 (`ACCOUNTING_DEFAULTS_VERSION`): los comercios existentes reciben una sola vez las
  cuentas y reglas nuevas y el nombre «Proveedores nacionales» (si no lo habían renombrado); también al
  barrido, aunque no haya nada que contabilizar.

## Pruebas
`apps/api/test/phase19-purchases.e2e.ts` (compra con IVA y retenciones, kardex y costo promedio,
mercancía por recibir y recepción del bodeguero, conversión de entradas, nota crédito, gastos pagados y
a crédito, pagos parciales y de varias facturas, antigüedad, caja menor, anulación, documento soporte,
multi-tenant, plan y roles, idempotencia, actualización v3) y `packages/shared/src/purchases.test.ts`.
