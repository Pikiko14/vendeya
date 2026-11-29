import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { createServer } from 'node:http';
import { WorkerModule } from './worker/worker.module';

/** Entrada del worker (apps/worker la ejecuta): colas BullMQ + cron, sin servidor HTTP público. */
export async function bootstrapWorker() {
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  createServer((req, res) => {
    res.writeHead(req.url === '/health' ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(req.url === '/health' ? '{"status":"ok"}' : '{}');
  }).listen(Number(process.env.WORKER_HEALTH_PORT ?? 3003), process.env.HOST || '0.0.0.0');
  return app;
}

if (require.main === module) void bootstrapWorker();
