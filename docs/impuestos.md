# Impuestos — Contabilidad fase 3 (partes A y B)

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
IVA de prestadores del exterior (F325), renta (F110/F210), correcciones de declaraciones (casillas 25/26) y anulación de
una presentación registrada (hoy: corrección manual con un comprobante del contador), sanciones automáticas.

## 10. Pruebas
`apps/api/test/phase21-taxes.e2e.ts` y `packages/shared/src/taxes.test.ts`.

---

# Parte B — ICA y ReteICA por municipio, impuesto al consumo, bolsas plásticas y Régimen SIMPLE

API en `apps/api/src/taxes/` (`taxes-local.service.ts`, `taxes-inc.service.ts`, `taxes-simple.service.ts`,
`taxes-obligations-b.service.ts`, `plastic-bags.ts`), cálculos puros en `packages/shared/src/taxes-local.ts` y
semillas en `packages/shared/src/tax-defaults-b.ts`. Contrato REST para el panel: `impuestos-api-B.md` (notas de la
sesión). Misma función de plan (`accounting`), mismos roles y el mismo aviso `TAX_DISCLAIMER` que la parte A.

## B1. Fuentes oficiales (investigación del 2026-12-02, `impuestos-fuentes-B.md`)

| Tema | Fuente | Estado |
|---|---|---|
| ICA Bogotá — tarifas 2025-2026 | Acuerdo 65 de 2002 art. 3 (+ Acuerdo 780 de 2020 art. 6), SISJUR | Tarifas confirmadas; correspondencia CIIU → grupo **por validar** (`verified:false` en esas filas) |
| ICA Bogotá — Acuerdo 1084 de 2026 | Art. 21 (sustituye el art. 3 del Acuerdo 65), compilado en el Decreto Distrital 517 de 2026 | Confirmado. Transición como datos: bimestrales desde noviembre-diciembre de 2026 (**lectura de VendeYa**, por validar), anuales desde 2027 |
| Bogotá: periodicidad, avisos, bomberil, calendario | Res. SDH 195 de 2025; Decreto 517 de 2026 arts. 93-95, 152-153, 278, 424-439; Decreto 639 de 2025 | Confirmado: bimestral si el impuesto a cargo del año anterior supera 391 UVT; avisos 15 %; bomberil 1 % desde 43.498 UVT (2026) — 38.000 UVT del acuerdo nuevo con año de vigencia por validar |
| Medellín | Acuerdo 093 de 2023 (Gaceta 5281) arts. 43, 61-68, 71, 76-106; calendario Res. 202550100057 de 2025 | Tarifas confirmadas en el acuerdo; modificaciones posteriores **no revisadas**. ReteICA 1,8 ‰ fija y base de 15 UVT (confirmado) |
| Cali | Decreto 0416 de 2021 (compilado) arts. 76, 93-127; calendario Res. 0607 de 2025 | Tarifas por validar (Acuerdos 0529/2022 y 0586/2024 no legibles). Bomberil sobre el predial, no sobre el ICA |
| Barranquilla | — | **Sin investigar**: estructura vacía, `researched:false`, `verified:false`. VendeYa no calcula su ICA hasta que la plataforma cargue los datos |
| Bucaramanga | Decreto 0040 de 2022 (compilado) arts. 76-103, 393-401 | Compilado de 2022 (vigencia 2026 por validar); correspondencia CIIU → código municipal sugerida; calendario 2026 no localizado |
| INC restaurantes y bares | Arts. 512-1, 512-9, 512-11 a 512-13 E.T.; formulario 310 (Res. DIAN 16 de 2019) | Confirmado: 8 %, no responsables < 3.500 UVT con un local, franquicias excluidas |
| Bolsas plásticas | Art. 512-15 E.T.; Circular DIAN 000005 de 2025 ($73 en 2026) | 2026 confirmado; 2025 ($70) **por validar** |
| SIMPLE | Arts. 903-916 E.T. (art. 908 mod. Ley 2277 de 2022 y Sent. C-540 de 2023); Res. DIAN 81 de 2024 (2593) y 187 de 2024 (260); calendario DIAN 2026 | Tarifas confirmadas; rangos bimestrales de profesionales (3P) **por validar**; casillas de 2593/260 genéricas (anexos no legibles) |

## B2. Nada fijo por año ni por ciudad

| Dato | Dónde vive | Edita |
|---|---|---|
| Tarifas por actividad (con vigencia `from`/`to` y `appliesTo` para transiciones), periodicidad, regímenes (simplificado, preferencial, no declarante), avisos, bomberil, ICA consolidado del SIMPLE, ReteICA (tarifa fija o de la actividad, base mínima, periodicidad), calendario y casillas genéricas | `MunicipalTaxParams` (código DANE + año) | Plataforma: `PUT /api/platform/tax-local/municipal/:cityCode/:year` (auditado `platform.tax_municipal`) |
| Tarifa por bolsa y niveles, tarifa y umbral del INC, tablas del SIMPLE (anticipo y anual), exoneración de anticipos, calendario del SIMPLE y del IVA anual | `TaxNationalParams` (año) | Plataforma: `PUT /api/platform/tax-local/national/:year` (auditado `platform.tax_national`) |
| Formularios 310, 2593 y 260 | `TaxFormDefinition` | `PUT /api/platform/tax-params/forms/:form/:version` |

Las semillas se crean si faltan (`seedTaxParamsB`); nunca pisan lo editado. Si una ciudad o un año no tiene fechas, el
calendario devuelve `calendarMissing` en la obligación y `missingCalendars` con el mensaje «carga las fechas…».

## B3. Datos del comercio (migración `20261218110000_taxes_b`, aditiva)

- `TaxEstablishment` (RLS `tenant_isolation` FORCE): sede (`locationId`) → municipio (`cityCode` DANE), actividad CIIU,
  grupo residual, principal (`isMain`), avisos a la calle, sobretasa bomberil (null = según el umbral), régimen y
  periodicidad confirmados por el contador (`confirmedAt`).
- `TaxProfile`: `taxRegime` (ORDINARIO/SIMPLE), `simpleGroup` (1, 2, 3, 3P, 6), `incResponsible` (null = sugerido),
  `incFranchise`, `plasticBagsEnabled`, `prevYearIncome` (ingresos de un año escritos por el contador).
- `TaxDeclaration` y `TaxDeadlineAlert`: columna `jurisdiction` (municipio de ICA/ReteICA; '' en las nacionales) dentro
  de la llave única. Obligaciones válidas: `IVA, RETENCION, ICA, RETEICA, INC, SIMPLE_ANTICIPO, SIMPLE_ANUAL`.
- `Order.plasticBags` / `plasticBagTax` y `PosSale.plasticBags` (por defecto 0: compatible con lo existente).

## B4. Cómo se calcula

**Atribución de ingresos a la ciudad.** Cada venta queda en el libro con el centro de costo de su sede; la sede
pertenece a un establecimiento y el establecimiento a un municipio. Lo que no tiene sede (facturas electrónicas
directas, movimientos manuales) o es de una sede sin establecimiento va al **establecimiento principal** (se informa en
`attribution.unassignedIncome`). Base = cuentas 41 (sin 4175) − 4175, sin los comprobantes de las declaraciones.

**ICA** (por ciudad y periodo, `AAAA-Bn` bimestral o `AAAA` anual según el régimen): por establecimiento, base ×
tarifa por mil de su CIIU (el código más largo; en transiciones, la tarifa vigente en el primer mes del periodo y para
su periodicidad; si no hay, la residual del grupo, con aviso); avisos y tableros = % del ICA de los establecimientos con
avisos; sobretasa bomberil = % del ICA si el establecimiento está marcado o si los ingresos del año llegan al umbral
(Bogotá: solo en el último bimestre o en la anual); menos la ReteICA que te practicaron (13551801, atribuida igual que
los ingresos) y el saldo a favor de la declaración anterior de la misma ciudad. Régimen sugerido con los ingresos del
año anterior en la ciudad (simplificado de Medellín ≤ 2.500 UVT, preferencial de Bucaramanga < 1.500 UVT con cuota
fija, Bogotá bimestral si el impuesto supera 391 UVT). Los regímenes que no declaran no generan obligación.

**ReteICA practicada** (por ciudad; bimestral o mensual según la ciudad): comprobantes con 2368 cuya sede está en la
ciudad (o del principal). Regla de la ciudad: Medellín 1,8 ‰ fija y 15 UVT (aviso si Compras o una retención usan otra
tarifa; `POST /taxes/reteica/05001/align` ajusta Compras); Bogotá, Cali y Bucaramanga: tarifa de la actividad del
proveedor (aviso para revisarla por proveedor).

**Impuesto al consumo (310, bimestral, mismas fechas que el IVA bimestral)**: INC del libro (24950501) por comprobante,
con la base del documento (líneas INC_8 del pedido o del POS, subtotales INC de la factura); bolsas (24950502) con la
cantidad del pedido. Responsable sugerido: personas jurídicas, o naturales con ingresos del año anterior ≥ 3.500 UVT
(UVT del año anterior) o con más de un local, que vendan productos INC_8. Franquicias: no causan INC (aviso). Casillas
27/34 (restaurantes) y 40–49 (bolsas: cantidades sin redondear, impuesto en miles; la casilla 50 no suma cantidades).

**Bolsas plásticas**: en el POS (`plasticBags` de la venta) y en los pedidos del panel (`plasticBags`). Impuesto =
bolsas × tarifa del año, guardado en `Order.plasticBagTax`. **El total cobrado no cambia**: al contabilizar la venta el
impuesto se separa del ingreso y va a **24950502** (regla Venta → «Impuesto a las bolsas plásticas»). Para cobrarlo al
cliente, el comercio vende la bolsa como producto (p. ej. «Bolsa plástica» a $73, excluida) o lo incluye en el precio.

**SIMPLE**: anticipo bimestral = ingresos del bimestre × tarifa del grupo según el rango del bimestre en UVT; el ICA
consolidado por municipio (tarifa por mil del grupo en `simpleConsolidated` de la ciudad) se informa como componente
**integrado** (componente nacional = SIMPLE − ICA) y se adiciona el INC del bimestre (24950501). Personas naturales con
ingresos del año anterior ≤ 3.500 UVT: sin anticipos. Anual (260): tarifa anual + INC del año − anticipos presentados.
Con SIMPLE se ocultan (lo dice la ley): retención en la fuente (art. 911 E.T.), ICA municipal (integrado, art. 907),
INC en el 310 (va en el 2593/260, DUR 1.6.1.13.2.50 par. 2; las bolsas siguen en el 310) e IVA bimestral o
cuatrimestral (pasa a una declaración anual `AAAA`, art. 915).

## B5. Asientos (idempotentes, `TAX_DECLARATION`) — evento de reglas «ICA, impuesto al consumo y SIMPLE» (`LOCAL_TAXES`)

Cuentas nuevas (versión de reglas 5, los comercios existentes las reciben una vez): 13552002 saldo a favor de ICA,
13559501 anticipos del SIMPLE, 24040501 SIMPLE por pagar, 24120502 avisos y tableros, 24120503 sobretasa bomberil,
24950502 bolsas plásticas, 51150501/02/03 gasto de ICA, avisos y bomberil, 54050501 impuesto SIMPLE.

| Evento | Débito | Crédito |
|---|---|---|
| Venta con bolsas | — | 24950502 (bolsas × tarifa) en lugar de esa parte del ingreso |
| Presentación del ICA | 51150501 ICA, 51150502 avisos, 51150503 bomberil (pesos exactos); 13552002 si queda saldo a favor | 13551801 ReteICA sufrida (por cliente), 13552002 saldo anterior, 24120501 valor a pagar (miles); ajuste al peso |
| Pago del ICA | 24120501 (+ intereses 53052002) | Banco |
| Pago de ReteICA | 23680101 por proveedor | Banco; ajuste al peso |
| Pago del 310 | 24950501 y 24950502 del periodo | Banco; ajuste al peso |
| Pago del anticipo SIMPLE | 13559501 | Banco |
| Presentación del SIMPLE anual | 54050501 impuesto del año; 24950501 INC del año | 13559501 anticipos aplicados; 24040501 por pagar; ajuste al peso |
| Pago del SIMPLE anual | 24040501 | Banco |

Tercero de las líneas municipales: «terceros varios» (el municipio no se crea como tercero; el contador puede
reclasificar). El ICA se registra como gasto **al presentar**: si el contador lo causa cada mes, debe ajustar la regla.

## B6. Lo que el contador debe validar (parte B)

1. Tarifas por validar: correspondencia CIIU de Bogotá (tabla anterior al 1084), Medellín (modificaciones posteriores
   al Acuerdo 093), Cali (Acuerdos 0529/2022 y 0586/2024), Bucaramanga (códigos municipales y vigencia 2026).
2. Transición del Acuerdo 1084 (desde qué bimestre aplica a los bimestrales) y el umbral de la sobretasa bomberil.
3. **Barranquilla**: cargar tarifas, periodicidad, ReteICA, avisos, bomberil y calendario antes de usarla.
4. Atribución de ingresos por sede y los ingresos sin sede asignados al establecimiento principal; exclusiones e
   ingresos fuera del municipio (casilla 12 genérica en 0).
5. Casillas municipales y del 2593/260: diseño **genérico** (no son los formularios oficiales).
6. SIMPLE: rangos bimestrales del grupo 3P, tratamiento del componente ICA (integrado en la tarifa) y tarifas del ICA
   consolidado por ciudad (en las semillas solo está Bogotá 2027); INC del SIMPLE en la declaración anual.
7. Bolsas: tarifa 2025 ($70) sin confirmar; niveles diferenciales (VendeYa usa la tarifa plena); la factura
   electrónica aún no lleva el tributo de bolsas (debe indicar el número de bolsas y su valor).
8. Calendarios no cargados: ICA anual 2026 de Medellín y Cali, Barranquilla, Bucaramanga, SIMPLE anual e IVA anual del
   año gravable 2026 (vencen en 2027).

## B7. Pruebas
`apps/api/test/phase22-taxes-b.e2e.ts` y `packages/shared/src/taxes-local.test.ts`.

# Datos fiscales unificados (migración `20261220110000_fiscal_unified`, aditiva)

Ya no hay «perfiles tributarios» repetidos: Impuestos lee los datos del negocio y de cada sede desde
`FiscalProfileService` (`apps/api/src/fiscal/`).

- **Negocio** (`BusinessFiscalProfile`): NIT/DV, tipo de persona, razón social, régimen ordinario/SIMPLE y grupo,
  responsabilidades del RUT (gran contribuyente = O-13), responsable de IVA, **periodicidad del IVA** (sugerencia y
  confirmación auditada movidas aquí: `POST /api/fiscal/business/periodicity`), municipio principal, agentes de retención,
  impuesto al consumo, franquicia y bolsas plásticas.
- **Sedes** (`LocationFiscalProfile`, reemplaza a `TaxEstablishment` en los cálculos): municipio DANE, CIIU principal y
  secundarias, declara ICA allí, tarifa sugerida (ciudad + CIIU) o **tarifa propia con su fuente**, avisos y tableros,
  vende con INC, principal, régimen/periodicidad municipal y bomberil. Un establecimiento = una sede con municipio; el ICA
  atribuye cada ingreso a la ciudad de su sede (centro de costo) y usa su tarifa.
- En Impuestos quedan solo los ajustes operativos (`TaxProfile.notifyEmails`, `autoCertificates`, `prevYearIncome`).
- Compatibilidad por una versión: `PUT /taxes/profile`, `PUT /taxes/profile/b`, `POST /taxes/profile/periodicity` y
  `POST/PUT /taxes/establishments` (el `id` ahora es la sede; sin sede → 400 `LOCATION_REQUIRED`) escriben en los datos
  unificados. `GET /taxes/home` trae `fiscalMissing` (p. ej. «Para calcular el ICA de la sede Norte falta su actividad
  CIIU» con enlace a `/configuracion/sedes/<id>?campo=ciiu`).
- Unificación: la primera lectura combina Facturación, Impuestos, Contabilidad, Compras y los establecimientos (los que no
  tenían sede pasan a la sede libre de su misma ciudad; si no hay, quedan como diferencia para revisar). Gana el valor más
  reciente; cada diferencia queda en `fiscal.merge_conflict` y en `GET /api/fiscal/conflicts`.
- Pruebas: `apps/api/test/phase23-fiscal-unified.e2e.ts`.
