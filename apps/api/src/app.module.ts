import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { TerminusModule } from '@nestjs/terminus';
import { ThrottlerModule } from '@nestjs/throttler';
import { UserThrottlerGuard } from './common/user-throttler.guard';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { randomUUID } from 'node:crypto';
import { LoggerModule } from 'nestjs-pino';
import { AccessGuard } from './common/access.guard';
import { als } from './common/context';
import { CryptoModule } from './common/crypto.service';
import { AllExceptionsFilter } from './common/exceptions.filter';
import { RedisModule } from './common/redis.service';
import { env } from './config/env';
import { CoreModule } from './core.module';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { MerchantsModule } from './merchants/merchants.module';
import { UsersModule } from './users/users.module';
import { FEATURE_MODULES } from './feature-modules';

const REQ_ID = /^[A-Za-z0-9-]{8,64}$/;

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: env().NODE_ENV === 'test' ? 'silent' : env().LOG_LEVEL,
        // Correlation ID: se acepta el del proxy si es válido; si no, se genera.
        genReqId: (req, res) => {
          const incoming = req.headers['x-request-id'];
          const id = typeof incoming === 'string' && REQ_ID.test(incoming) ? incoming : randomUUID();
          res.setHeader('x-request-id', id);
          return id;
        },
        // Sin datos personales ni contenido de mensajes en los logs.
        serializers: {
          req: (req: { id: string; method: string; url: string }) => ({
            id: req.id,
            method: req.method,
            path: String(req.url).split('?')[0],
          }),
          res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
        },
        redact: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token'],
        autoLogging: { ignore: (req) => req.url === '/api/health' },
      },
    }),
    JwtModule.register({ global: true, secret: env().JWT_ACCESS_SECRET, signOptions: { algorithm: 'HS256' } }),
    ThrottlerModule.forRootAsync({
      useFactory: () => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: Number(process.env.THROTTLE_LIMIT ?? 240) }],
        skipIf: () => env().NODE_ENV === 'test' && process.env.THROTTLE_IN_TESTS !== 'true',
        storage: env().NODE_ENV === 'test' ? undefined : new ThrottlerStorageRedisService(env().REDIS_URL),
      }),
    }),
    ScheduleModule.forRoot(),
    TerminusModule,
    PrismaModule,
    RedisModule,
    CryptoModule,
    CoreModule,
    AuthModule,
    MerchantsModule,
    UsersModule,
    ...FEATURE_MODULES,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // Contexto por petición (AsyncLocalStorage): request id, IP, y luego usuario/tenant desde el guard.
    consumer
      .apply((req: { id?: string; ip?: string }, _res: unknown, next: () => void) => {
        als.run({ requestId: req.id, ip: req.ip }, next);
      })
      .forRoutes('*path');
  }
}
