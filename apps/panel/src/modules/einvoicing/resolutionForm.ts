import { numberingResolutionSchema, type EDocumentType, type NumberingResolutionInput } from '@vendeya/shared';

export interface ResolutionForm {
  documentType: EDocumentType;
  resolutionNumber: string;
  prefix: string;
  rangeFrom: number | null;
  rangeTo: number | null;
  validFrom: string;
  validTo: string;
  technicalKey: string;
}

const MESSAGES: Record<string, string> = {
  rangeFrom: 'Escribe el número inicial del rango',
  rangeTo: 'Escribe el número final del rango',
  validFrom: 'Elige la fecha de inicio de la vigencia',
  validTo: 'Elige la fecha final de la vigencia',
  technicalKey: 'La clave técnica debe tener al menos 8 caracteres',
};

/** Valida el formulario con el esquema compartido y devuelve errores por campo. */
export function resolutionErrors(f: ResolutionForm): { ok: true; data: NumberingResolutionInput; errors: Record<string, string> } | { ok: false; errors: Record<string, string> } {
  const body: Record<string, unknown> = {
    documentType: f.documentType,
    resolutionNumber: f.resolutionNumber.trim(),
    prefix: f.prefix.trim().toUpperCase(),
    rangeFrom: f.rangeFrom === null ? undefined : Number(f.rangeFrom),
    rangeTo: f.rangeTo === null ? undefined : Number(f.rangeTo),
    validFrom: f.validFrom,
    validTo: f.validTo,
  };
  if (f.technicalKey.trim()) body.technicalKey = f.technicalKey.trim();
  const r = numberingResolutionSchema.safeParse(body);
  if (r.success) return { ok: true, data: r.data, errors: {} };
  const errors: Record<string, string> = {};
  for (const issue of r.error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!errors[key]) errors[key] = issue.code === 'custom' || key === 'resolutionNumber' || key === 'prefix' ? issue.message : (MESSAGES[key] ?? issue.message);
  }
  return { ok: false, errors };
}
