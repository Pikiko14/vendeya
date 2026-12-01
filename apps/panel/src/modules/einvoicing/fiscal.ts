import { fiscalPartySchema, nitCheckDigit, type FiscalParty, type FiscalResponsibility, type IdType, type PersonType, type TaxRegime } from '@vendeya/shared';
import type { PartyView } from './api';

/** Borrador editable de datos fiscales (todo texto, como lo escribe la persona). */
export interface FiscalDraft {
  personType: PersonType;
  idType: IdType;
  idNumber: string;
  name: string;
  tradeName: string;
  regime: TaxRegime | '';
  responsibilities: FiscalResponsibility[];
  email: string;
  address: string;
  cityCode: string;
  phone: string;
}

export function emptyDraft(defaults: Partial<FiscalDraft> = {}): FiscalDraft {
  return {
    personType: 'NATURAL',
    idType: 'CC',
    idNumber: '',
    name: '',
    tradeName: '',
    regime: '',
    responsibilities: ['R-99-PN'],
    email: '',
    address: '',
    cityCode: '',
    phone: '',
    ...defaults,
  };
}

export function draftFromParty(p: PartyView | null | undefined, defaults: Partial<FiscalDraft> = {}): FiscalDraft {
  if (!p) return emptyDraft(defaults);
  return emptyDraft({
    personType: p.personType ?? 'NATURAL',
    idType: p.idType ?? 'CC',
    idNumber: p.idNumber ?? '',
    name: p.name ?? '',
    tradeName: p.tradeName ?? '',
    regime: p.regime ?? '',
    responsibilities: p.responsibilities?.length ? [...p.responsibilities] : ['R-99-PN'],
    email: p.email ?? '',
    address: p.address ?? '',
    cityCode: p.cityCode ?? '',
    phone: p.phone ?? '',
  });
}

/** Dígito de verificación en vivo para mostrar junto al NIT ("-7"), o null si no aplica. */
export function liveDv(idType: IdType, idNumber: string): number | null {
  if (idType !== 'NIT') return null;
  const digits = idNumber.trim();
  if (!/^\d{5,15}$/.test(digits)) return null;
  return nitCheckDigit(digits);
}

export function dvLabel(idType: IdType, idNumber: string): string {
  const dv = liveDv(idType, idNumber);
  return dv === null ? '' : `-${dv}`;
}

/** Documento con DV para mostrar: "900123456-7" o "1020304050". */
export function formatIdNumber(p: Pick<PartyView, 'idType' | 'idNumber' | 'dv'> | null | undefined): string {
  if (!p?.idNumber) return '—';
  if (p.idType === 'NIT') {
    const dv = p.dv ?? liveDv('NIT', p.idNumber);
    return dv === null || dv === undefined ? p.idNumber : `${p.idNumber}-${dv}`;
  }
  return p.idNumber;
}

const opt = (v: string) => (v.trim() ? v.trim() : undefined);

/** Convierte el borrador al cuerpo del contrato (sin vacíos y con el DV calculado para NIT). */
export function toFiscalParty(d: FiscalDraft): Record<string, unknown> {
  const idNumber = d.idNumber.trim();
  const dv = liveDv(d.idType, idNumber);
  const body: Record<string, unknown> = {
    personType: d.personType,
    idType: d.idType,
    idNumber,
    name: d.name.trim(),
    responsibilities: d.responsibilities.length ? d.responsibilities : ['R-99-PN'],
    email: d.email.trim(),
  };
  if (dv !== null) body.dv = dv;
  if (opt(d.tradeName)) body.tradeName = opt(d.tradeName);
  if (d.regime) body.regime = d.regime;
  if (opt(d.address)) body.address = opt(d.address);
  if (opt(d.cityCode)) body.cityCode = opt(d.cityCode);
  if (opt(d.phone)) body.phone = opt(d.phone);
  return body;
}

const FIELD_MESSAGES: Record<string, string> = {
  name: 'Escribe el nombre o la razón social',
  email: 'Escribe un correo válido',
  idNumber: 'Número de documento inválido',
  cityCode: 'Código DANE inválido (5 dígitos)',
  phone: 'Teléfono inválido',
  address: 'Dirección inválida',
  tradeName: 'Nombre comercial inválido',
};

/** Valida con el esquema compartido y devuelve errores por campo en español. */
export function validateDraft(d: FiscalDraft, opts: { requireAddress?: boolean } = {}): { ok: true; data: FiscalParty } | { ok: false; errors: Record<string, string> } {
  const r = fiscalPartySchema.safeParse(toFiscalParty(d));
  const errors: Record<string, string> = {};
  if (!r.success) {
    for (const issue of r.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      if (errors[key]) continue;
      errors[key] = issue.code === 'custom' ? issue.message : (FIELD_MESSAGES[key] ?? issue.message);
    }
  }
  if (opts.requireAddress) {
    if (!d.address.trim()) errors.address ??= 'La dirección es obligatoria para el emisor';
    if (!d.cityCode.trim()) errors.cityCode ??= 'El municipio es obligatorio para el emisor';
  }
  if (Object.keys(errors).length || !r.success) return { ok: false, errors };
  return { ok: true, data: r.data };
}
