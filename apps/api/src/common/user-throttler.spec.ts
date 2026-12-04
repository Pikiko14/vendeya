import { JwtService } from '@nestjs/jwt';
import { UserThrottlerGuard } from './user-throttler.guard';

describe('límite por usuario', () => {
  const jwt = new JwtService({ secret: 'secreto-de-prueba-suficientemente-largo' });
  const guard = Object.create(UserThrottlerGuard.prototype) as UserThrottlerGuard;
  Object.assign(guard, { jwt });
  const tracker = (req: Record<string, unknown>) => (guard as unknown as { getTracker(r: unknown): Promise<string> }).getTracker(req);
  const token = (sub: string, extra: Record<string, unknown> = {}) => jwt.sign({ sub, sid: 's', typ: 'access', ...extra }, { issuer: 'vendeya', audience: 'vendeya-api', algorithm: 'HS256' });

  it('dos asesores en la misma oficina (misma IP) tienen cupos separados', async () => {
    expect(await tracker({ ip: '1.2.3.4', headers: { authorization: `Bearer ${token('ana')}` } })).toBe('u:ana');
    expect(await tracker({ ip: '1.2.3.4', headers: { authorization: `Bearer ${token('luis')}` } })).toBe('u:luis');
  });

  it('sin sesión o con token falso se limita por IP', async () => {
    expect(await tracker({ ip: '1.2.3.4', headers: {} })).toBe('ip:1.2.3.4');
    const falso = new JwtService({ secret: 'otro-secreto-cualquiera-de-atacante' }).sign({ sub: 'ana', typ: 'access' }, { issuer: 'vendeya', audience: 'vendeya-api' });
    expect(await tracker({ ip: '5.6.7.8', headers: { authorization: `Bearer ${falso}` } })).toBe('ip:5.6.7.8');
  });
});
