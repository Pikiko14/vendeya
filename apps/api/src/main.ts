import { Logger as NestLogger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { timingSafeEqual } from 'node:crypto';
import { AppModule } from './app.module';
import { env } from './config/env';

export function configureApp(app: NestExpressApplication) {
  const e = env();
  app.set('trust proxy', 1); // detrás de Caddy/Cloudflare: IP real para rate limiting
  app.disable('x-powered-by');
  app.setGlobalPrefix('api');
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] },
      },
      hsts: { maxAge: 31_536_000, includeSubDomains: true, preload: true },
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(compression({ threshold: 1024 }));
  app.use(cookieParser());
  // Límite de tamaño de cuerpo (anti-DoS). Las subidas de archivos usan multer con su propio límite.
  app.useBodyParser('json', { limit: '512kb' });
  app.useBodyParser('urlencoded', { limit: '64kb', extended: false });
  const origins = e.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors({
    origin: (origin, cb) => cb(null, !origin || origins.includes(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Vendeya-Csrf', 'Idempotency-Key', 'X-Request-Id', 'X-Store-Session'],
    maxAge: 600,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      stopAtFirstError: false,
      validationError: { target: false, value: false },
    }),
  );
  app.enableShutdownHooks();
}

function swagger(app: NestExpressApplication) {
  const e = env();
  if (!e.SWAGGER_ENABLED) return;
  if (e.NODE_ENV === 'production') {
    // Swagger protegido con autenticación básica en producción.
    app.use('/api/docs', (req: Request, res: Response, next: NextFunction) => {
      const expected = Buffer.from(`Basic ${Buffer.from(`${e.SWAGGER_USER}:${e.SWAGGER_PASSWORD}`).toString('base64')}`);
      const got = Buffer.from(req.headers.authorization ?? '');
      if (got.length === expected.length && timingSafeEqual(got, expected)) return next();
      res.setHeader('WWW-Authenticate', 'Basic realm="docs"');
      res.status(401).end();
    });
  }
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('VendeYa API').setVersion('0.1.0').addBearerAuth().build(),
  );
  SwaggerModule.setup('api/docs', app, doc, { customSiteTitle: 'VendeYa API' });
}

async function bootstrap() {
  const e = env();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, rawBody: true });
  app.useLogger(app.get(Logger));
  configureApp(app);
  swagger(app);
  const server = await app.listen(e.PORT, '0.0.0.0');
  // Mitigación de slowloris / conexiones colgadas.
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 65_000;
  new NestLogger('Bootstrap').log(`VendeYa API escuchando en :${e.PORT}`);
}

if (require.main === module) void bootstrap();
