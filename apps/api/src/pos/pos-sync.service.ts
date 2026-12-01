import { HttpException, Injectable, Logger } from '@nestjs/common';
import { ZodError } from 'zod';
import { PosSalesService } from './pos-sales.service';
import { PosSessionsService } from './pos-sessions.service';
import { syncSchema } from './pos.schemas';
import { PosService } from './pos.service';

type OpResult = { seq: number; kind: string; ok: true; result: unknown } | { seq: number; kind: string; ok: false; error: { status: number; code: string; message: string | string[]; retryable: boolean } };

/**
 * Sincronización de la cola offline del POS. Procesa las operaciones en orden de `seq`; cada una es
 * idempotente por su clientId, así que reenviar el mismo lote no duplica nada. Si una operación de
 * un turno falla, se omiten las siguientes de ESE turno (el orden importa: no se cierra un turno
 * cuyas ventas no entraron) y quedan marcadas como pendientes para el cierre.
 */
@Injectable()
export class PosSyncService {
  private readonly logger = new Logger('PosSync');

  constructor(
    private readonly pos: PosService,
    private readonly sessions: PosSessionsService,
    private readonly sales: PosSalesService,
  ) {}

  private error(e: unknown): { status: number; code: string; message: string | string[]; retryable: boolean } {
    if (e instanceof ZodError) return { status: 400, code: 'VALIDATION_ERROR', message: e.issues.map((i) => `${i.path.join('.') || 'datos'}: ${i.message}`), retryable: false };
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const body = e.getResponse() as string | { message?: string | string[]; code?: string };
      const message = typeof body === 'string' ? body : (body.message ?? e.message);
      const code = typeof body === 'string' ? 'ERROR' : (body.code ?? 'ERROR');
      // 5xx, 408, 423 (PIN bloqueado) y 429 son transitorios: el dispositivo reintenta con el mismo clientId.
      return { status, code, message: status >= 500 ? 'Error temporal del servidor' : message, retryable: status >= 500 || status === 408 || status === 423 || status === 429 };
    }
    this.logger.warn(`Operación de sincronización falló: ${(e as Error)?.message}`);
    return { status: 500, code: 'INTERNAL_ERROR', message: 'Error temporal del servidor', retryable: true };
  }

  async sync(body: unknown) {
    await this.pos.assertPlan();
    const dto = syncSchema.parse(body);
    const ops = [...dto.ops].sort((a, b) => a.seq - b.seq);
    const failedSessions = new Set<string>();
    const results: OpResult[] = [];
    for (const op of ops) {
      const p = op.payload as Record<string, unknown>;
      const sessionKey = String((op.kind === 'openSession' ? p.clientId : p.sessionClientId) ?? '');
      const opClientId = typeof p.clientId === 'string' ? p.clientId : null;
      if (sessionKey && failedSessions.has(sessionKey)) {
        results.push({ seq: op.seq, kind: op.kind, ok: false, error: { status: 409, code: 'SKIPPED_PREVIOUS_FAILED', message: 'Se omitió porque una operación anterior del mismo turno falló', retryable: true } });
        if (opClientId && (op.kind === 'sale' || op.kind === 'movement')) await this.sessions.markPending(sessionKey, opClientId);
        continue;
      }
      try {
        let result: unknown;
        if (op.kind === 'openSession') {
          if (p.deviceId !== undefined && p.deviceId !== dto.deviceId) throw new HttpException({ message: 'El dispositivo de la apertura no coincide', code: 'DEVICE_MISMATCH' }, 400);
          result = await this.sessions.open({ ...p, deviceId: dto.deviceId });
        } else if (op.kind === 'movement') result = await this.sessions.movement(sessionKey, p);
        // Lo que llega por la cola ya ocurrió en la tienda: se procesa como venta sin conexión.
        else if (op.kind === 'sale') result = await this.sales.create(p, { forceOffline: true });
        else result = await this.sessions.close(sessionKey, p);
        results.push({ seq: op.seq, kind: op.kind, ok: true, result });
      } catch (e) {
        const error = this.error(e);
        results.push({ seq: op.seq, kind: op.kind, ok: false, error });
        if (sessionKey) failedSessions.add(sessionKey);
        if (opClientId && sessionKey && (op.kind === 'sale' || op.kind === 'movement')) await this.sessions.markPending(sessionKey, opClientId);
      }
    }
    return { deviceId: dto.deviceId, processed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }
}
