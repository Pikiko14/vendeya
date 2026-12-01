<script setup lang="ts">
import { formatCOP, formatDateTime, POS_PAYMENT_METHODS } from '@vendeya/shared';
import { computed, ref, watch } from 'vue';
import type { PosLocationInfo, PosSaleRecord } from '@/pos/types';

/**
 * Tirilla térmica (80 mm o 58 mm). Diseño monoespaciado, sin colores: es lo que se imprime.
 * El QR del documento electrónico se dibuja en el cliente con `qrcode` (cargado bajo demanda).
 */
const props = defineProps<{ sale: PosSaleRecord; merchantName: string; location: PosLocationInfo | null; footer: string | null; width: '80' | '58'; copy?: boolean }>();

/** Datos de la tirilla que devuelve el servidor (NIT, régimen, resolución…), cuando la venta ya sincronizó. */
interface ServerReceipt {
  merchant?: { name?: string; legalName?: string; nit?: string | null; regime?: string | null; address?: string | null; phone?: string | null; city?: string | null };
  document?: { resolutionText?: string | null; keyName?: string; contingency?: boolean } | null;
  legend?: string | null;
}
const srv = computed(() => (props.sale.result?.receipt ?? null) as ServerReceipt | null);
const m = computed(() => srv.value?.merchant ?? null);
const doc = computed(() => props.sale.result?.document ?? null);
const number = computed(() => {
  const r = props.sale.result;
  if (doc.value?.fullNumber) return doc.value.fullNumber;
  if (r?.orderNumber) return `Venta #${r.orderNumber}`;
  return null;
});
const docTitle = computed(() => {
  if (props.sale.document === 'INVOICE') return 'Factura electrónica de venta';
  if (props.sale.document === 'POS') return 'Documento equivalente electrónico (POS)';
  return 'Comprobante de venta';
});
const pendingDoc = computed(() => props.sale.document !== 'NONE' && (!doc.value || !doc.value.cufe));
const qr = ref<string | null>(null);

watch(
  () => doc.value?.qrData,
  async (data) => {
    qr.value = null;
    if (!data) return;
    try {
      const QR = await import('qrcode');
      qr.value = await QR.toDataURL(data, { margin: 0, width: 220, errorCorrectionLevel: 'M' });
    } catch {
      qr.value = null;
    }
  },
  { immediate: true },
);
</script>

<template>
  <div class="receipt" :class="width === '58' ? 'receipt-58' : 'receipt-80'" data-testid="receipt">
    <p v-if="copy" class="r-center r-bold r-big" data-testid="receipt-copy">*** COPIA ***</p>
    <p class="r-center r-bold r-big">{{ m?.name || merchantName }}</p>
    <p v-if="m?.legalName && m.legalName !== m.name" class="r-center">{{ m.legalName }}</p>
    <p v-if="m?.nit" class="r-center">NIT {{ m.nit }}</p>
    <p v-if="m?.regime" class="r-center">{{ m.regime }}</p>
    <p v-if="location" class="r-center">{{ location.name }}</p>
    <p v-if="m?.address || location?.address" class="r-center">{{ m?.address || location?.address }}<template v-if="m?.city || location?.city">, {{ m?.city || location?.city }}</template></p>
    <p v-if="m?.phone || location?.phone" class="r-center">Tel. {{ m?.phone || location?.phone }}</p>
    <p class="r-sep" />
    <p class="r-center r-bold">{{ docTitle }}</p>
    <p v-if="number" class="r-center r-bold">{{ number }}</p>
    <p class="r-center">Provisional: {{ sale.provisionalNumber }}</p>
    <p>{{ formatDateTime(sale.createdAt) }}</p>
    <p>Caja: {{ sale.registerName }} · {{ sale.cashierName }}</p>
    <p v-if="sale.customer">Cliente: {{ sale.customer.name }}<template v-if="sale.customer.document"> · {{ sale.customer.document }}</template></p>
    <p v-else>Cliente: Consumidor final</p>
    <p class="r-sep" />
    <div v-for="(l, i) in sale.lines" :key="i" class="r-line">
      <p>{{ l.name }}<template v-if="l.detail"> ({{ l.detail }})</template></p>
      <p class="r-row">
        <span>{{ l.quantity }} x {{ formatCOP(l.unitPrice) }}</span><span>{{ formatCOP(l.quantity * l.unitPrice) }}</span>
      </p>
      <p v-if="l.discount" class="r-row"><span>&nbsp;&nbsp;Descuento</span><span>-{{ formatCOP(l.discount) }}</span></p>
    </div>
    <p class="r-sep" />
    <p class="r-row"><span>Subtotal</span><span>{{ formatCOP(sale.totals.subtotal) }}</span></p>
    <p v-if="sale.totals.lineDiscounts + sale.totals.globalDiscount" class="r-row">
      <span>Descuentos</span><span>-{{ formatCOP(sale.totals.lineDiscounts + sale.totals.globalDiscount) }}</span>
    </p>
    <p class="r-row r-bold r-big"><span>TOTAL</span><span>{{ formatCOP(sale.totals.total) }}</span></p>
    <template v-if="sale.taxes.length">
      <p class="r-sep" />
      <p class="r-row r-bold"><span>Impuesto</span><span>Base / Valor</span></p>
      <p v-for="t in sale.taxes" :key="t.label" class="r-row">
        <span>{{ t.label }}</span><span>{{ formatCOP(t.base) }} / {{ formatCOP(t.tax) }}</span>
      </p>
    </template>
    <p class="r-sep" />
    <p v-for="(p, i) in sale.payments" :key="i" class="r-row">
      <span>{{ POS_PAYMENT_METHODS[p.method] }}<template v-if="p.reference"> ({{ p.reference }})</template></span>
      <span>{{ formatCOP(p.method === 'CASH' ? (p.received ?? p.amount) : p.amount) }}</span>
    </p>
    <p class="r-row r-bold"><span>Cambio</span><span>{{ formatCOP(sale.change) }}</span></p>
    <template v-if="sale.document !== 'NONE'">
      <p class="r-sep" />
      <template v-if="doc?.cufe">
        <p class="r-bold">{{ sale.document === 'INVOICE' ? 'CUFE' : 'CUDE' }}:</p>
        <p class="r-break">{{ doc.cufe }}</p>
        <img v-if="qr" :src="qr" alt="Código QR del documento electrónico" class="r-qr" />
      </template>
      <p v-if="srv?.document?.resolutionText" class="r-small">{{ srv.document.resolutionText }}</p>
      <p v-if="pendingDoc" class="r-center r-bold">{{ sale.status === 'synced' ? 'Documento electrónico pendiente de envío a la DIAN' : 'Documento en contingencia / pendiente de envío' }}</p>
    </template>
    <p v-if="sale.document === 'NONE'" class="r-center r-small">{{ srv?.legend || 'Comprobante de venta sin validez fiscal (no es factura electrónica).' }}</p>
    <p v-if="sale.status === 'voided'" class="r-center r-bold r-big">*** VENTA ANULADA ***</p>
    <p class="r-sep" />
    <p v-if="footer" class="r-center">{{ footer }}</p>
    <p v-else class="r-center">¡Gracias por su compra!</p>
    <p v-if="copy" class="r-center r-bold">*** COPIA · no es un nuevo documento ***</p>
    <p class="r-center r-small">Generado con VendeYa</p>
  </div>
</template>

<style scoped>
.receipt {
  font-family: ui-monospace, 'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace;
  color: #000;
  background: #fff;
  line-height: 1.25;
  padding: 3mm 2mm;
}
.receipt-80 {
  width: 76mm;
  font-size: 12px;
}
.receipt-58 {
  width: 54mm;
  font-size: 10px;
}
.r-center {
  text-align: center;
}
.r-bold {
  font-weight: 700;
}
.r-big {
  font-size: 1.15em;
}
.r-small {
  font-size: 0.85em;
}
.r-row {
  display: flex;
  justify-content: space-between;
  gap: 4px;
}
.r-row > span:last-child {
  text-align: right;
  white-space: nowrap;
}
.r-sep {
  border-top: 1px dashed #000;
  margin: 4px 0;
}
.r-line {
  margin-bottom: 2px;
}
.r-break {
  word-break: break-all;
  font-size: 0.85em;
}
.r-qr {
  display: block;
  margin: 6px auto;
  width: 34mm;
  height: 34mm;
  image-rendering: pixelated;
}
.receipt-58 .r-qr {
  width: 28mm;
  height: 28mm;
}
</style>
