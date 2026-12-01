import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import { ctx } from './context';

/** Errores genéricos al cliente, sin stack traces ni detalles internos (A05). */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();
    if (!res || typeof res.status !== 'function') return; // contexto no HTTP (ws)
    const requestId = ctx().requestId;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Ocurrió un error inesperado. Intenta de nuevo.';
    let code = 'INTERNAL_ERROR';
    /** Errores estructurados por línea (p. ej. CSS personalizado): solo 4xx y con forma fija. */
    let errors: Array<{ line: number; column: number; message: string }> | undefined;
    /** Datos estructurados de errores de negocio 4xx (p. ej. líneas con precio cambiado en el POS). */
    let details: Record<string, unknown> | undefined;

    if (exception instanceof ThrottlerException) {
      status = 429;
      message = 'Demasiadas solicitudes. Espera un momento e intenta de nuevo.';
      code = 'RATE_LIMITED';
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') message = body;
      else if (body && typeof body === 'object') {
        const b = body as { message?: string | string[]; code?: string; errors?: unknown };
        message = b.message ?? exception.message;
        code = b.code ?? HttpStatus[status] ?? 'ERROR';
        const d = (body as { details?: unknown }).details;
        if (status < 500 && d && typeof d === 'object' && !Array.isArray(d)) details = d as Record<string, unknown>;
        if (status < 500 && Array.isArray(b.errors)) {
          errors = b.errors.slice(0, 50).flatMap((e) => {
            const x = e as { line?: unknown; column?: unknown; message?: unknown };
            return typeof x.line === 'number' && typeof x.message === 'string'
              ? [{ line: x.line, column: typeof x.column === 'number' ? x.column : 1, message: x.message.slice(0, 300) }]
              : [];
          });
        }
      }
      if (status >= 500) message = 'Ocurrió un error inesperado. Intenta de nuevo.';
    } else if (exception instanceof ZodError) {
      status = 400;
      code = 'VALIDATION_ERROR';
      message = exception.issues.map((i) => `${i.path.join('.') || 'datos'}: ${i.message}`);
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = 409;
        code = 'CONFLICT';
        message = 'Ya existe un registro con esos datos.';
      } else if (exception.code === 'P2025') {
        status = 404;
        code = 'NOT_FOUND';
        message = 'Recurso no encontrado.';
      } else if (exception.code === 'P2003') {
        status = 400;
        code = 'INVALID_REFERENCE';
        message = 'Referencia inválida.';
      }
    }

    if (status >= 500) {
      // Solo el tipo y mensaje del error; nunca cuerpo de la petición ni datos personales.
      const err = exception as Error;
      this.logger.error({ requestId, path: req?.route?.path ?? req?.path, err: err?.name, msg: err?.message?.slice(0, 300) });
    }

    res.status(status).json({ statusCode: status, code, message, ...(errors?.length ? { errors } : {}), ...(details ? { details } : {}), requestId });
  }
}
