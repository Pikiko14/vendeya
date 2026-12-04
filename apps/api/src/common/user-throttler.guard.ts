import { Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectThrottlerOptions, InjectThrottlerStorage, ThrottlerGuard, type ThrottlerModuleOptions, type ThrottlerStorage } from '@nestjs/throttler';

/**
 * Límite de peticiones por USUARIO cuando hay sesión válida (token verificado), y por IP cuando no.
 * Así varios asesores detrás de la misma conexión (una oficina, un call center) no comparten el
 * cupo. El token se verifica aquí: un token falso no puede gastar el cupo de otro usuario.
 * La protección por IP de volumen sigue en Caddy (1200/min por IP).
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    private readonly jwt: JwtService,
  ) {
    super(options, storage, reflector);
  }

  protected override async getTracker(req: Record<string, any>): Promise<string> {
    const header: unknown = req.headers?.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      try {
        const p = await this.jwt.verifyAsync<{ sub?: string; typ?: string }>(header.slice(7), { algorithms: ['HS256'], issuer: 'vendeya', audience: 'vendeya-api' });
        if (p.typ === 'access' && p.sub) return `u:${p.sub}`;
      } catch {
        /* token inválido o vencido: se limita por IP */
      }
    }
    return `ip:${String(req.ip ?? req.ips?.[0] ?? 'desconocida')}`;
  }
}
