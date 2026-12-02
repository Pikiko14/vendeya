# Impuestos — Contabilidad fase 3 (parte A)

IVA (formulario 300), retención en la fuente (formulario 350), certificados de retención, retenciones que te
practicaron, calendario tributario con avisos y registro de declaraciones (presentación y pago con su
contabilización). Planes **Pro** y **Distribuidor** (función `accounting`). API en `apps/api/src/taxes/*`
(Swagger: `taxes`), asientos en `apps/api/src/accounting/accounting-taxes.plans.ts`, núcleo compartido en
`packages/shared/src/taxes.ts` (cálculos puros y esquemas) y `packages/shared/src/tax-defaults.ts` (semillas).
Contrato REST para el panel: `impuestos-api-A.md` (notas de la sesión).

> **Aviso (constante `TAX_DISCLAIMER`).** VendeYa prepara un **borrador** con lo que registraste. VendeYa **no
> presenta** la declaración: se presenta y se paga en el portal de la DIAN (MUISCA) con la firma electrónica del
> responsable. **El contador debe revisarla** antes de presentarla.

## 1. Fuentes oficiales (investigación del 2026-12-02)

| Tema | Fuente | Estado |
|---|---|---|
| Periodicidad del IVA | Art. 600 E.T. (mod. art. 196 Ley 1819 de 2016); arts. 1.6.1.13.2.30/31 DUR 1625 de 2016 (D. 2229 de 2023). Bimestral: grandes contribuyentes, responsables de los arts. 477/481 y quienes tuvieron ingresos brutos ≥ **92.000 UVT** el año anterior; cuatrimestral: los demás | Confirmado. La conversión a pesos con la UVT del año anterior es convención doctrinal (**por validar**) |
| Formulario 300 | Res. DIAN 000019 de 2020, art. 3 (compilada en el art. 1.2.2.18 de la Res. DIAN 000227 de 2025); PDF e instructivo 2020 | Confirmado. Casillas temporales 104–107 (D. Legislativo 175 de 2025) no incluidas |
| Formulario 350 | Res. DIAN 000031 de 2024 (desde el 1 ago 2024; art. 1.2.2.26 Res. 227 de 2025); PDF e instructivo 2024 | Confirmado. Casillas 211/212 temporales no incluidas |
| Calendario | Decreto 2229 de 2023 (7.º a 16.º día hábil del mes de vencimiento por último dígito del NIT, sin DV); calendarios oficiales 2025 y 2026 de la DIAN; ajuste de julio 2026 por el festivo de la Ley 2578 de 2026 (Comunicado DIAN 092 de 2026) | Confirmado (2026 con el PDF modificado el 2026-07-01) |
| Certificado de retención en la fuente | Art. 381 E.T.; art. 1.6.1.12.12 DUR (sin firma autógrafa); plazo: último día hábil de marzo (art. 1.6.1.13.2.40 DUR) | Confirmado |
| Certificado de ReteIVA | Art. 615 par. 2 E.T.; arts. 1.6.1.12.13 y 1.6.1.13.2.42 DUR: **obligatorio y periódico**, dentro de los 15 días calendario siguientes al bimestre | Confirmado (periodo del retenedor o del retenido: **por validar**; VendeYa usa el bimestre) |
| ReteIVA que te practicaron | F300 casilla 85; se imputa en el periodo en que te la practicaron **o en cualquiera de los dos siguientes** (art. 1.6.1.6.6 DUR) | Confirmado (el instructivo dice otra cosa: se sigue el DUR) |
| Sin operaciones | No se presenta IVA ni retención en periodos sin operaciones (arts. 1.6.1.13.2.30 par. 2, .31 par. 1 y .33 par. 5 DUR) | Confirmado |
| UVT | 2025 = $49.799 (Res. 000193 de 2024); 2026 = $52.374 (Res. 000238 de 2025) — en `FiscalYearParams` | Confirmado |

## 2. Nada fijo por año: datos editables

| Dato | Dónde vive | Edita |
|---|---|---|
| UVT | `FiscalYearParams` | Plataforma (`/api/platform/fiscal-years/:year`) |
| Umbral de periodicidad (UVT), días de aviso (10/5/1), calendario por dígito | `TaxYearParams` (sembrado desde `TAX_YEAR_DEFAULTS`) | Plataforma (`PUT /api/platform/tax-params/:year`, auditado `platform.tax_params`) |
| Casillas de los formularios 300/350 por versión (fórmulas, redondeo a miles) | `TaxFormDefinition` (sembrado desde `TAX_FORM_DEFAULTS`) | Plataforma (`PUT /api/platform/tax-params/forms/:form/:version`, auditado `platform.tax_form`) |
| Bases y tarifas de retención (compras) | `FiscalYearParams.withholdingConcepts` (fase 2) | Plataforma (`/api/platform/withholding-periods/:year`) |

Las semillas se crean si faltan (`seedTaxParams` en `plan-bootstrap.ts`, también al primer uso); nunca pisan lo
editado. Cada entrada del calendario y cada casilla lleva `verified` y `source`. Para un año nuevo la plataforma
carga el calendario publicado por la DIAN; si falta, el panel muestra «Aún no está cargado el calendario».

## 3. Modelo de datos (migración `20261216110000_taxes`, aditiva)

- Globales: `TaxYearParams` (año → umbral, `alertDays`, `calendar`), `TaxFormDefinition` (formulario + versión →
  `validFrom`, `rounding`, `casillas`).
- Del comercio (RLS `tenant_isolation` FORCE, en `tenant-models.json`): `TaxProfile` (NIT, tipo de persona, gran
  contribuyente, responsable de IVA, ciudad de las retenciones, periodicidad confirmada y su base, correos de aviso,
  certificados automáticos), `TaxDeclaration` (obligación + periodo único; `PENDING|FILED|PAID`, número de
  formulario, copia de las casillas presentadas, valor a pagar, saldo a favor, pago, comprobantes y adjuntos),
  `TaxDeadlineAlert` (único por obligación + periodo + umbral: idempotencia de los avisos), `TaxCertificateLog`
  (descargas, envíos y expedición automática con `dedupeKey` único).
- El perfil reutiliza Facturación electrónica (`FiscalProfile`: NIT, razón social, dirección, régimen, O-13 gran
  contribuyente) y Compras (`PurchaseSettings`: agente de retención y de ReteIVA, IVA descontable).

## 4. Cómo se calcula

### Periodos
`AAAA-B1…B6` (IVA bimestral), `AAAA-C1…C3` (cuatrimestral), `AAAA-MM` (retención mensual). La periodicidad
sugerida compara los ingresos del año anterior (cuentas 41 sin 4175 del libro) con `umbral × UVT del año anterior`;
el contador la confirma (`POST /taxes/profile/periodicity`, auditado con la base del cálculo y si difiere de la
sugerida). Si la contabilidad no tiene el año completo, el contador escribe los ingresos.

### IVA (formulario 300)
La liquidación sale **del libro**: cada comprobante contabilizado del periodo que toca 2408, 135517 o 41 (sin los
comprobantes de las propias declaraciones) se clasifica con su documento de origen:

| Origen | Clasificación | Desglose por tarifa |
|---|---|---|
| Pedido / venta POS (`ORDER`) | Venta (o devolución si es reverso) | Líneas del pedido o del POS (misma regla del asiento) |
| Factura electrónica (`EDOC` SALE) | Venta | `taxSubtotals` (19 %, 5 %, 0 % exento, excluido) |
| Nota crédito (`EDOC` CREDIT_NOTE) y reversos de ventas | Devolución en ventas → casillas 42 y 79 | Del documento |
| Compra / gasto (`PURCHASE_INVOICE`) | IVA descontable (bienes si es mercancía o concepto compras; servicios si no) | Líneas de la compra |
| Nota crédito de proveedor | IVA recuperado en devoluciones en compras → casilla 66 | Líneas devueltas |
| Caja menor (legalización) | IVA descontable de servicios | Gastos del reembolso |
| Movimiento manual | Se incluye con advertencia «revisa que deba ir» | Tarifa inferida |

El IVA contabilizado de cada comprobante se reparte por tarifa con el desglose del documento (enteros exactos), así
que **la liquidación suma exactamente lo del libro**. Bases de compras (casillas 50–57) desde los documentos del
periodo. Resultado: generado − descontable − ReteIVA imputada − saldo a favor anterior (casillas 82–93, valores
redondeados a miles como pide la DIAN).

**Soporte válido (IVA descontable).** Definición operativa (arts. 771-2 y 616-1 E.T.), en `ivaSupportStatus`:
documento soporte electrónico aceptado, **o** proveedor con **NIT** (no «terceros varios») **y** número de factura o
CUFE. En caja menor (no guarda el número de factura): proveedor con NIT y foto o PDF adjunto. Lo que no cumple **se
excluye** de la declaración con su motivo; sigue en 24080201 y aparece como diferencia explicada.

**Saldo a favor anterior.** Casilla 93 de la declaración anterior presentada; si no está registrada, el saldo
calculado del periodo anterior (hasta 6 periodos hacia atrás, no antes de la fecha de inicio de la contabilidad).

**ReteIVA que te practicaron.** La del periodo, más lo no imputado de los dos periodos anteriores **ya presentados**
(un periodo no presentado la imputa en su propia declaración). Al presentar se guarda `reteIvaApplied` por periodo
para no imputarla dos veces; el contador puede elegir los periodos (`reteIvaPeriods`).

**Conciliación con el libro** (`reconciliation`): saldo del periodo de 240801 y 240802 vs. liquidación;
`explained.excludedDeductible` (sin soporte); `unexplained` debe ser 0 (`balanced`); además `gaps` (movimientos
pendientes de contabilizar, facturas electrónicas aceptadas y compras sin asiento) y `documentDifferences` (IVA del
comprobante ≠ IVA del documento). `complete` = sin nada de lo anterior.

### Retención en la fuente (formulario 350)
Comprobantes del mes con 2365/2367 (2368 ReteICA solo informativa: es municipal). Concepto y base desde las
retenciones de la compra; las notas crédito y anulaciones van en las casillas 77 y 81 (menos retenciones por
operaciones anuladas). Conceptos → casillas: compras y agrícolas → 36/61; servicios, transporte, hoteles y
restaurantes, vigilancia, aseo y temporales → 31/56; honorarios y comisiones → 29/54; arrendamientos → 33/58;
otros → 41/66; ReteIVA → 79. Conciliación: suma por concepto = 2365 + 2367 del mes = pasivos por proveedor.

### Retenciones que te practicaron
Cuentas 135515 (renta), 135517 (IVA) y 135518 (ICA) por periodo y cliente, con su uso: anticipo de renta, F300
casilla 85 (ventana de tres periodos), anticipo del ICA municipal.

## 5. Asientos (idempotentes con `AccountingSourceLog`, tipo `TAX_DECLARATION`)

Cuentas nuevas en la semilla del PUC (versión de reglas 4: los comercios existentes las reciben una vez) y evento de
reglas **«Declaraciones de impuestos»** (`TAX_SETTLEMENT`, editable en *Contabilidad → Avanzado → Reglas*):

| Código | Nombre | Uso |
|---|---|---|
| 135520 · **13552001** | Saldo a favor en declaraciones de IVA | Saldo a favor que pasa al periodo siguiente |
| 240805 · **24080501** | IVA por pagar según declaración | IVA declarado pendiente de pago |
| **53052002** | Intereses de mora por impuestos | Intereses pagados con la declaración |
| 429581 · **42958101** / 5395 · 539581 · **53958101** | Ajuste al peso | Redondeo a miles de la DIAN |

| Evento | Débito | Crédito |
|---|---|---|
| **Presentación del IVA** (`SETTLEMENT`, nota, fecha de presentación) | 24080101 IVA generado neto de devoluciones; 13552001 si queda saldo a favor (casilla 93) | 24080201 IVA descontable con soporte válido neto de devoluciones; 13551701 ReteIVA imputada (por cliente); 13552001 saldo a favor anterior; 24080501 valor a pagar (casilla 88); ajuste al peso |
| **Pago del IVA** (`TAX_PAYMENT`, egreso) | 24080501; 53052002 intereses | Banco, caja o billetera |
| **Pago de retenciones** (`TAX_PAYMENT`, egreso) | Cada pasivo 2365xx / 23670101 del mes por proveedor (saldo del libro); 53052002 intereses | Banco; ajuste al peso (casilla 87 en miles) |

Tercero de las cuentas de impuestos: DIAN (NIT 800197268). El IVA descontable sin soporte **no** se cierra: queda en
24080201 para que el contador lo reclasifique al costo o gasto. Los comprobantes de declaraciones se excluyen de la
liquidación y de la conciliación (no ensucian el periodo siguiente). Reprocesar o `POST …/repost` no duplica.

## 6. Calendario, avisos y certificados automáticos

- Obligaciones: IVA según periodicidad si es responsable; retención mensual si es agente de retención o de ReteIVA.
  Un periodo terminado sin movimientos se marca `required: false` (no hay que presentarlo).
- Trabajo repetible del worker en la cola `taxes` (`daily`, 7:00 a. m. hora de Colombia), por comercio con la
  función: avisos a 10, 5 y 1 días (`alertDays` del año) con el valor estimado del borrador; un aviso por
  obligación + periodo + umbral (`INSERT … ON CONFLICT DO NOTHING`); se ven en `GET /taxes/alerts`, en el inicio de
  Impuestos y como pendiente `TAX_DEADLINE` del inicio contable (enlace `/impuestos`); correo a dueños,
  administradores y contadores activos y a los correos adicionales del perfil (servicio de correo existente).
- Certificados automáticos (si `autoCertificates`): ReteIVA del bimestre anterior dentro de los 15 días siguientes y
  retención en la fuente del año anterior entre enero y marzo, por correo a los proveedores con correo; uno por
  proveedor y periodo (`dedupeKey`), auditados (`taxes.certificate_auto_sent`).

## 7. Roles y auditoría
Lectura: OWNER, ADMIN, ACCOUNTANT, READONLY. Escritura (perfil, periodicidad, presentar, pagar, adjuntar, enviar
certificados): OWNER, ADMIN, ACCOUNTANT. Se auditan: `taxes.profile`, `taxes.periodicity`,
`taxes.declaration.file|pay|attach`, `taxes.certificate_download|sent|auto_sent`, `platform.tax_params`,
`platform.tax_form` y los comprobantes (`accounting.*`).

## 8. Lo que el contador debe validar
1. Periodicidad confirmada y, si cambió, la casilla 24 de la primera declaración del año.
2. Exclusiones por soporte inválido y su reclasificación; IVA de movimientos manuales.
3. Ingresos en la casilla 40 (domicilios y otros registrados sin IVA): pueden estar gravados.
4. Casillas que VendeYa no calcula (importaciones, AIU, exportaciones, licores, sanciones, autorretenciones, pagos al
   exterior, casilla 90 de devolución): vienen en 0.
5. Casilla 89 (fórmula marcada por validar), ventana de imputación de ReteIVA y concepto «honorarios y comisiones».
6. Certificados: dirección del agente y ciudad donde se consignó la retención.
7. Cuentas del cierre (13552001, 24080501, 53052002, ajuste al peso) y el tratamiento de intereses y sanciones.

## 9. Fuera de alcance / pendientes
Régimen Simple (declaración anual consolidada de IVA y anticipos), IVA de prestadores del exterior (F325),
impuesto al consumo, renta (F110/F210), ICA municipal, correcciones de declaraciones (casillas 25/26) y anulación de
una presentación registrada (hoy: corrección manual con un comprobante del contador), sanciones automáticas.

## 10. Pruebas
`apps/api/test/phase21-taxes.e2e.ts` y `packages/shared/src/taxes.test.ts`.
