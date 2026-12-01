import { PREVIEW_QUERY, globalText, sectionText, type GlobalTextKey, type PreviewMedia, type PreviewSelection, type SectionType, type StoreDesign } from '@vendeya/shared';

/**
 * Modo vista previa del editor visual (`?vy_preview=1`). El borrador vive SOLO en memoria del
 * navegador (useState no se serializa porque solo se escribe en el cliente) y nunca se persiste.
 */
export interface PreviewState {
  design: StoreDesign | null;
  media: PreviewMedia | null;
  selected: PreviewSelection | null;
  /** CSS personalizado del borrador ya re-saneado en el cliente ('' = nada que inyectar). */
  customCss: string;
}

export const usePreviewState = () => useState<PreviewState>('vyPreview', () => ({ design: null, media: null, selected: null, customCss: '' }));

/** true cuando la URL pide vista previa (en SSR y en el cliente, para que la hidratación coincida). */
export function useVyPreview() {
  const route = useRoute();
  return computed(() => route.query[PREVIEW_QUERY] === '1');
}

/**
 * Atributos de selección para el editor; vacíos fuera de la vista previa.
 * Uso: v-bind="pv.field('title')", v-bind="pv.item(i)".
 */
export function usePreviewAttrs() {
  const on = useVyPreview();
  return {
    on,
    field: (name: string): Record<string, string> => (on.value ? { 'data-vy-field': name } : {}),
    item: (index: number): Record<string, string> => (on.value ? { 'data-vy-item': String(index) } : {}),
  };
}

/** Texto global efectivo (copy del comercio o el valor por defecto). Texto plano. */
export function useGlobalText() {
  const info = useStoreInfo();
  return (key: GlobalTextKey) => globalText(info.value?.copy, key);
}

/** Texto interno efectivo de una sección. */
export const textOf = (s: { type: SectionType; texts?: Record<string, string> }, key: string) => sectionText(s, key);
