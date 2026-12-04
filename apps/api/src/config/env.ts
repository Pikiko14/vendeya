import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

/** Secreto de desarrollo de los webhooks de facturación: en producción se rechazan los webhooks si no se cambia. */
export const DEV_EINVOICING_SECRET = 'dev_einvoicing_webhook_secret_0123456789';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().default(3000),
    /** Interfaz de escucha. En Railway usa '::' (la red privada es IPv6; '::' también acepta IPv4). */
    HOST: z.string().regex(/^[0-9a-fA-F:.]{2,45}$/).default('0.0.0.0'),
    APP_URL: z.string().url().default('http://localhost:5173'),
    PANEL_URL: z.string().url().default('http://localhost:5173'),
    STOREFRONT_URL: z.string().url().default('http://localhost:3001'),
    /** Dominio base de la plataforma: tiendas en {slug}.PUBLIC_DOMAIN y CNAME tiendas.PUBLIC_DOMAIN. */
    PUBLIC_DOMAIN: z
      .string()
      .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'PUBLIC_DOMAIN debe ser un dominio (ej. vendeloya.tech)')
      .default('vendeya.co'),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    DATABASE_URL: z.string().min(1),
    DATABASE_URL_SYSTEM: z.string().min(1),
    REDIS_URL: z.string().default('redis://localhost:6379'),
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET debe tener al menos 32 caracteres'),
    APP_ENCRYPTION_KEY: z.string().min(32, 'APP_ENCRYPTION_KEY debe ser base64 de 32 bytes'),
    APP_ENCRYPTION_KEY_PREVIOUS: z.string().optional(),
    INTERNAL_QUEUE_SECRET: z.string().min(24),
    S3_ENDPOINT: z.string().default('http://localhost:9000'),
    S3_PUBLIC_ENDPOINT: z.string().default('http://localhost:9000'),
    S3_REGION: z.string().default('us-east-1'),
    S3_BUCKET: z.string().default('vendeya'),
    S3_ACCESS_KEY: z.string().default(''),
    S3_SECRET_KEY: z.string().default(''),
    SMTP_HOST: z.string().default('localhost'),
    SMTP_PORT: z.coerce.number().default(1025),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    MAIL_FROM: z.string().default('VendeYa <no-reply@vendeya.co>'),
    GOTENBERG_URL: z.string().default('http://localhost:3005'),
    META_MODE: z.enum(['simulated', 'live']).default('simulated'),
    META_APP_ID: z.string().optional(),
    /** Configuration ID del Embedded Signup (Meta → WhatsApp → Embedded Signup). Público; sin él el panel usa el modo manual. */
    META_CONFIG_ID: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^\d{5,25}$/, 'META_CONFIG_ID debe ser numérico').optional()),
    META_APP_SECRET: z.string().default(''),
    META_VERIFY_TOKEN: z.string().default(''),
    META_GRAPH_VERSION: z.string().default('v21.0'),
    /** Mensajes de WhatsApp procesados en paralelo por el worker (el orden por cliente lo garantiza un candado). */
    META_WEBHOOK_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(20),
    GATEWAY_EVENTS_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(20),
    /** Envíos de asesores por Cloud API en paralelo. */
    CHAT_OUTBOUND_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(20),
    AI_MODE: z.enum(['simulated', 'live']).default('simulated'),
    /** Fotos de producto con IA (OpenAI Images). Sin llave queda en modo simulado. */
    IMAGE_AI_MODE: z.enum(['simulated', 'live']).default('simulated'),
    OPENAI_API_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(20).optional()),
    IMAGE_AI_MODEL: z.string().regex(/^[a-z0-9.-]{3,40}$/).default('gpt-image-1'),
    IMAGE_AI_QUALITY: z.enum(['low', 'medium', 'high']).default('low'),
    ANTHROPIC_API_KEY: z.string().optional(),
    PAYMENTS_MODE: z.enum(['simulated', 'live']).default('simulated'),
    WOMPI_EVENTS_SECRET: z.string().optional(),
    /** Cuenta de Wompi de la PLATAFORMA (cobro de planes). Llaves pub_test_/pub_prod_. */
    WOMPI_PUBLIC_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^pub_(test|prod)_[A-Za-z0-9]+$/, 'WOMPI_PUBLIC_KEY inválida').optional()),
    WOMPI_INTEGRITY_SECRET: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(8).optional()),
    TURNSTILE_MODE: z.enum(['simulated', 'live']).default('simulated'),
    TURNSTILE_SECRET: z.string().optional(),
    WA_GATEWAY_MODE: z.enum(['simulated', 'live']).default('simulated'),
    /** Facturación electrónica: secreto HMAC de los webhooks del proveedor tecnológico. */
    EINVOICING_WEBHOOK_SECRET: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(24).default(DEV_EINVOICING_SECRET)),
    /** URL base del proveedor tecnológico real (solo modo live). */
    EINVOICING_PROVIDER_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional()),
    /** Retardo del acuse simulado de la DIAN (ms). */
    EINVOICING_SIM_DELAY_MS: z.coerce.number().int().min(0).max(600_000).default(3000),
    SWAGGER_ENABLED: bool,
    SWAGGER_USER: z.string().optional(),
    SWAGGER_PASSWORD: z.string().optional(),
    MFA_ENFORCED: bool,
    ALERT_TELEGRAM_BOT_TOKEN: z.string().optional(),
    ALERT_TELEGRAM_CHAT_ID: z.string().optional(),
    LOG_LEVEL: z.string().default('info'),
    COOKIE_SECURE: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    const weak = (v: string) => /dev_|change_me|changeme|secret$/i.test(v);
    for (const key of ['JWT_ACCESS_SECRET', 'INTERNAL_QUEUE_SECRET', 'APP_ENCRYPTION_KEY'] as const) {
      if (weak(env[key])) ctx.addIssue({ code: 'custom', path: [key], message: 'Secreto de desarrollo en producción' });
    }
    if (env.META_MODE === 'live' && !env.META_APP_SECRET)
      ctx.addIssue({ code: 'custom', path: ['META_APP_SECRET'], message: 'Requerido con META_MODE=live' });
    if (env.AI_MODE === 'live' && !env.ANTHROPIC_API_KEY)
      ctx.addIssue({ code: 'custom', path: ['ANTHROPIC_API_KEY'], message: 'Requerido con AI_MODE=live' });
    if (env.PAYMENTS_MODE === 'live')
      for (const key of ['WOMPI_PUBLIC_KEY', 'WOMPI_INTEGRITY_SECRET', 'WOMPI_EVENTS_SECRET'] as const)
        if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Requerido con PAYMENTS_MODE=live' });
    if (env.SWAGGER_ENABLED && (!env.SWAGGER_USER || !env.SWAGGER_PASSWORD))
      ctx.addIssue({ code: 'custom', path: ['SWAGGER_USER'], message: 'Swagger en producción requiere usuario y clave' });
  });

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

/** Valida variables de entorno al arrancar (falla rápido, sin exponer valores). */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuración inválida:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export const isProd = () => env().NODE_ENV === 'production';
export const isTest = () => env().NODE_ENV === 'test';
