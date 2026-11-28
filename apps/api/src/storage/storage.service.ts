import { Global, Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env';

/**
 * Almacenamiento de objetos (MinIO compatible S3) en bucket PRIVADO.
 * Todo acceso de lectura es por URL firmada. Las claves son aleatorias y por comercio.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3: S3Client;
  private readonly signer: S3Client;
  private readonly bucket: string;
  /** Almacén en memoria para pruebas (sin MinIO). */
  private readonly memory = new Map<string, Buffer>();

  constructor() {
    const e = env();
    this.bucket = e.S3_BUCKET;
    const common = {
      region: e.S3_REGION,
      forcePathStyle: true,
      credentials: { accessKeyId: e.S3_ACCESS_KEY, secretAccessKey: e.S3_SECRET_KEY },
    };
    this.s3 = new S3Client({ ...common, endpoint: e.S3_ENDPOINT });
    // Las URLs firmadas se generan con el host público para que el navegador las resuelva.
    this.signer = new S3Client({ ...common, endpoint: e.S3_PUBLIC_ENDPOINT });
  }

  private get inMemory() {
    return env().NODE_ENV === 'test';
  }

  async onModuleInit() {
    if (this.inMemory) return;
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      try {
        await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket }));
        this.logger.log(`Bucket ${this.bucket} creado (privado)`);
      } catch (e) {
        this.logger.warn(`No se pudo verificar el bucket: ${(e as Error).message}`);
      }
    }
  }

  async put(key: string, body: Buffer, contentType: string) {
    if (this.inMemory) {
      this.memory.set(key, body);
      return;
    }
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  async get(key: string): Promise<Buffer | null> {
    if (this.inMemory) return this.memory.get(key) ?? null;
    try {
      const out = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return Buffer.from(await out.Body!.transformToByteArray());
    } catch {
      return null;
    }
  }

  async delete(key: string) {
    if (this.inMemory) {
      this.memory.delete(key);
      return;
    }
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key })).catch(() => undefined);
  }

  /**
   * URL firmada. Para imágenes públicas del catálogo se firma con fecha fija por día (URL estable
   * y cacheable por CDN/SSR) y vigencia de 2 días. Para adjuntos privados (comprobantes, chat) se
   * usa vigencia corta (5 minutos).
   */
  async signedUrl(key: string | null | undefined, mode: 'public' | 'private' = 'public'): Promise<string | null> {
    if (!key) return null;
    if (this.inMemory) return `memory://${key}`;
    const now = new Date();
    const signingDate =
      mode === 'public' ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) : now;
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: mode === 'public' ? 2 * 86_400 : 300,
      signingDate,
    });
  }
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
