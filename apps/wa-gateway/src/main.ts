import 'reflect-metadata';
import { Injectable, Logger, Module, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { createServer } from 'node:http';
import { BaileysSessions, GatewayEvent, Hooks, SessionProvider, SimulatedSessions } from './sessions';
import { sign, verify, type SignedEnvelope } from './security';

type Command =
  | { type: 'connect' | 'disconnect' | 'logout'; merchantId: string; channelId: string }
  | { type: 'send'; merchantId: string; channelId: string; to: string; text: string; actions: Array<{ id: string; title: string; description?: string }>; image?: string; audio?: string; audioMime?: string; voice?: boolean; quoted?: { externalId: string; fromMe: boolean; text: string }; document?: string; documentMime?: string; fileName?: string; messageId: string };

function connection() {
  const u = new URL(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
  return { host: u.hostname, port: Number(u.port || 6379), password: u.password ? decodeURIComponent(u.password) : undefined, maxRetriesPerRequest: null as null };
}

/**
 * wa-gateway: sesiones de Baileys aisladas del API, SIN acceso a la base de datos.
 * Se comunica con el API solo por colas de Redis con mensajes firmados (HMAC).
 */
@Injectable()
class GatewayService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('WaGateway');
  private readonly redis = new Redis(connection());
  private readonly events = new Queue('wa-gateway-events', { connection: connection(), defaultJobOptions: { removeOnComplete: 1000, removeOnFail: 5000, attempts: 5, backoff: { type: 'exponential', delay: 1000 } } });
  private worker?: Worker;
  private provider!: SessionProvider;

  async onModuleInit() {
    const hooks: Hooks = {
      emit: async (evt: GatewayEvent) => {
        // Los eventos con adjunto pesan hasta ~11 MB: no se conservan en Redis después de procesarse.
        const heavy = evt.type === 'inbound' && !!evt.media;
        await this.events.add(evt.type, sign(evt), heavy ? { removeOnComplete: true, removeOnFail: 20 } : undefined);
      },
      setQr: async (channelId, dataUrl) => {
        if (dataUrl) await this.redis.set(`wa:qr:${channelId}`, dataUrl, 'EX', 90);
        else await this.redis.del(`wa:qr:${channelId}`);
      },
      markInbound: async (channelId, phone) => {
        await this.redis.sadd(`wa:inbound:${channelId}`, phone);
      },
      hasWrittenFirst: async (channelId, phone) => (await this.redis.sismember(`wa:inbound:${channelId}`, phone)) === 1,
    };
    this.provider = process.env.WA_GATEWAY_MODE === 'live' ? new BaileysSessions(hooks) : new SimulatedSessions(hooks);
    this.logger.log(`Modo ${process.env.WA_GATEWAY_MODE === 'live' ? 'Baileys real' : 'simulado'}`);
    await this.provider.restore();
    this.worker = new Worker(
      'wa-gateway-commands',
      async (job) => {
        const cmd = verify<Command>(job.data as SignedEnvelope<Command>);
        if (!cmd) {
          this.logger.warn('Comando con firma inválida descartado');
          return;
        }
        if (cmd.type === 'connect') await this.provider.connect(cmd.merchantId, cmd.channelId);
        else if (cmd.type === 'disconnect') await this.provider.disconnect(cmd.channelId, false);
        else if (cmd.type === 'logout') await this.provider.disconnect(cmd.channelId, true);
        else if (cmd.type === 'send') {
          // Las campañas y envíos masivos no existen en este gateway: solo respuestas 1 a 1.
          // Imagen en base64 (JPEG generado por el API), máximo ~3 MB.
          const image = typeof cmd.image === 'string' && cmd.image.length <= 4_000_000 ? cmd.image : undefined;
          const audio = typeof cmd.audio === 'string' && cmd.audio.length <= 22_000_000 ? cmd.audio : undefined;
          const audioMime = typeof cmd.audioMime === 'string' && /^audio\/[a-z0-9.+-]{2,20}$/.test(cmd.audioMime) ? cmd.audioMime : 'audio/ogg';
          // Documento (solo PDF) en base64, máximo ~10 MB; el nombre se limpia de rutas y caracteres raros.
          const document = typeof cmd.document === 'string' && cmd.document.length <= 14_000_000 ? cmd.document : undefined;
          const documentMime = cmd.documentMime === 'application/pdf' ? 'application/pdf' : undefined;
          const fileName = typeof cmd.fileName === 'string' ? cmd.fileName.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._ -]/g, '').slice(0, 80) || 'documento.pdf' : 'documento.pdf';
          await this.provider.send({ ...cmd, text: String(cmd.text).slice(0, 4096), actions: (cmd.actions ?? []).slice(0, 30), image, audio, audioMime, voice: cmd.voice === true, document: document && documentMime ? document : undefined, documentMime, fileName, quoted: cmd.quoted && typeof cmd.quoted.externalId === 'string' && cmd.quoted.externalId.length <= 128 ? { externalId: cmd.quoted.externalId, fromMe: cmd.quoted.fromMe === true, text: String(cmd.quoted.text ?? '').slice(0, 200) } : undefined });
        }
      },
      { connection: connection(), concurrency: 20 },
    );
    this.worker.on('failed', (_job, err) => this.logger.warn(`Comando falló: ${err.message}`));
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.provider?.shutdown();
    await this.events.close();
    this.redis.disconnect();
  }
}

@Module({ providers: [GatewayService] })
class GatewayModule {}

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(GatewayModule, { logger: ['log', 'warn', 'error'] });
  app.enableShutdownHooks();
  // /health para Docker (sin exponer puertos fuera de la red interna).
  createServer((req, res) => {
    res.writeHead(req.url === '/health' ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(req.url === '/health' ? '{"status":"ok"}' : '{}');
  }).listen(Number(process.env.PORT ?? 3002), process.env.HOST || '0.0.0.0');
}

void bootstrap();
