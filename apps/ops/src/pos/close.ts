import { formatCOP, POS_CASH_DIFF_SUPERVISOR_THRESHOLD, POS_CLOSE_REASON_MIN } from '@vendeya/shared';

/**
 * Reglas del cierre de caja (arqueo) en el POS, sin dependencias de la interfaz para poder probarlas:
 * - Con diferencia (contado ≠ esperado) el cajero confirma explícitamente un mensaje claro.
 * - Contar $0 con efectivo esperado exige una confirmación adicional ("la caja quedó sin efectivo").
 * - Si |diferencia| supera el umbral del comercio, se necesita PIN de supervisor y motivo (el servidor
 *   también lo exige). Sin conexión no se puede pedir el PIN: el cierre se guarda, queda marcado y se
 *   avisa al dueño.
 */

export type CloseKind = 'exact' | 'shortage' | 'surplus';

export interface CloseCheck {
  expected: number;
  counted: number;
  /** contado − esperado (negativo = faltante). */
  difference: number;
  absDifference: number;
  kind: CloseKind;
  threshold: number;
  /** Hay diferencia: mostrar la confirmación antes de cerrar. */
  needsConfirmation: boolean;
  /** Se contó $0 habiendo efectivo esperado: confirmación adicional obligatoria. */
  zeroCash: boolean;
  /** La diferencia supera el umbral: PIN de supervisor + motivo. */
  needsSupervisor: boolean;
  title: string;
  message: string;
  confirmLabel: string;
}

export interface CloseState {
  zeroCashConfirmed: boolean;
  reason: string;
  supervisorApproval: string | null;
  online: boolean;
}

export function closeCheck(input: { expectedCash: number; countedCash: number; threshold?: number | null }): CloseCheck {
  const expected = Math.round(input.expectedCash);
  const counted = Math.round(input.countedCash);
  const threshold = Math.max(0, Math.round(input.threshold ?? POS_CASH_DIFF_SUPERVISOR_THRESHOLD));
  const difference = counted - expected;
  const absDifference = Math.abs(difference);
  const kind: CloseKind = difference === 0 ? 'exact' : difference < 0 ? 'shortage' : 'surplus';
  const word = kind === 'shortage' ? 'faltante' : 'sobrante';
  const zeroCash = counted === 0 && expected > 0;
  return {
    expected,
    counted,
    difference,
    absDifference,
    kind,
    threshold,
    needsConfirmation: kind !== 'exact',
    zeroCash,
    needsSupervisor: absDifference > 0 && absDifference > threshold,
    title: kind === 'exact' ? 'La caja cuadra' : kind === 'shortage' ? 'Falta efectivo en la caja' : 'Sobra efectivo en la caja',
    message:
      kind === 'exact'
        ? `Contaste ${formatCOP(counted)}, justo lo esperado.`
        : zeroCash
          ? `Vas a cerrar la caja en $0, pero deberían quedar ${formatCOP(expected)}. Se registrará un faltante de ${formatCOP(absDifference)}. ¿Contaste bien los billetes y monedas?`
          : `Vas a registrar un ${word} de ${formatCOP(absDifference)} (esperado ${formatCOP(expected)}, contado ${formatCOP(counted)}). ¿Contaste bien los billetes y monedas?`,
    confirmLabel: kind === 'exact' ? 'Cerrar caja' : `Sí, cerrar con ${word}`,
  };
}

/** Qué le falta al cajero para poder cerrar (null = puede cerrar). */
export function closeBlocker(check: CloseCheck, state: CloseState): string | null {
  if (check.zeroCash && !state.zeroCashConfirmed) return 'Marca la casilla para confirmar que la caja quedó sin efectivo.';
  if (!check.needsSupervisor) return null;
  if (state.reason.trim().length < POS_CLOSE_REASON_MIN) return `Escribe el motivo de la diferencia (mínimo ${POS_CLOSE_REASON_MIN} letras).`;
  // Sin conexión no se puede pedir el PIN: se permite cerrar, queda marcado para revisión.
  if (state.online && !state.supervisorApproval) return 'Pide la aprobación de un supervisor (correo y PIN).';
  return null;
}

/** Códigos del servidor que indican que el cierre necesita aprobación/motivo: el turno se reabre en el equipo. */
export const CLOSE_APPROVAL_CODES = ['CLOSE_APPROVAL_REQUIRED', 'CLOSE_REASON_REQUIRED', 'APPROVAL_USED'] as const;
export const isCloseApprovalError = (code: string | undefined | null) => !!code && (CLOSE_APPROVAL_CODES as readonly string[]).includes(code);
