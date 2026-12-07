import { Logger } from '@nestjs/common';
import sharp from 'sharp';
import { safeFetch } from '../common/http';
import { env } from '../config/env';

export type GeneratedImage = { image: Buffer; model: string; costUsd: number };

/** Puerto de generación de imágenes (fotos de producto). Adaptador simulado y OpenAI. */
export interface ImageGenPort {
  readonly name: string;
  generate(prompt: string, label: string): Promise<GeneratedImage>;
}

/** Precio aproximado por imagen cuadrada 1024×1024 (USD), según calidad. */
const OPENAI_IMAGE_PRICE: Record<string, Record<string, number>> = {
  'gpt-image-1': { low: 0.011, medium: 0.042, high: 0.167 },
  'gpt-image-1-mini': { low: 0.005, medium: 0.011, high: 0.036 },
};

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

/** Simulado: tarjeta con el nombre del producto (sin red, sin costo). Para desarrollo y pruebas. */
export class SimulatedImageGen implements ImageGenPort {
  readonly name = 'simulated';
  async generate(_prompt: string, label: string): Promise<GeneratedImage> {
    const words = label.slice(0, 80).split(' ');
    const lines: string[] = [];
    for (const w of words) {
      const last = lines[lines.length - 1];
      if (last && `${last} ${w}`.length <= 22) lines[lines.length - 1] = `${last} ${w}`;
      else lines.push(w);
    }
    const text = lines
      .slice(0, 4)
      .map((l, i) => `<text x="512" y="${470 + i * 64}" font-family="Arial, sans-serif" font-size="48" font-weight="700" fill="#1f2937" text-anchor="middle">${xml(l)}</text>`)
      .join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eef2ff"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs><rect width="1024" height="1024" fill="url(#g)"/><circle cx="512" cy="300" r="110" fill="#c7d2fe"/><rect x="452" y="262" width="120" height="80" rx="14" fill="#6366f1"/><circle cx="512" cy="302" r="26" fill="#eef2ff"/>${text}<text x="512" y="900" font-family="Arial" font-size="28" fill="#6b7280" text-anchor="middle">Foto de referencia (simulada)</text></svg>`;
    return { image: await sharp(Buffer.from(svg)).png().toBuffer(), model: 'simulated', costUsd: 0 };
  }
}

/** OpenAI Images API (gpt-image-1): devuelve la imagen en base64. */
export class OpenAiImageGen implements ImageGenPort {
  readonly name = 'openai';
  private readonly logger = new Logger('OpenAiImageGen');

  async generate(prompt: string): Promise<GeneratedImage> {
    const e = env();
    const model = e.IMAGE_AI_MODEL;
    const res = await safeFetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${e.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt, size: '1024x1024', quality: e.IMAGE_AI_QUALITY, n: 1 }),
      timeoutMs: 120_000,
    });
    const data = (await res.json().catch(() => ({}))) as { data?: Array<{ b64_json?: string }>; error?: { message?: string; code?: string } };
    if (!res.ok || !data.data?.[0]?.b64_json) {
      const msg = String(data.error?.message ?? `HTTP ${res.status}`).slice(0, 200);
      this.logger.warn(`Generación de imagen falló: ${msg}`);
      if (data.error?.code === 'moderation_blocked' || /safety|moderation/i.test(msg)) throw new Error('El generador de imágenes rechazó la descripción de este producto. Prueba con otra descripción o sube la foto real.');
      throw new Error('No se pudo generar la foto en este momento. Intenta de nuevo en unos minutos.');
    }
    return { image: Buffer.from(data.data[0].b64_json, 'base64'), model, costUsd: OPENAI_IMAGE_PRICE[model]?.[e.IMAGE_AI_QUALITY] ?? 0.04 };
  }
}

export function createImageGen(): ImageGenPort {
  const e = env();
  return e.IMAGE_AI_MODE === 'live' && e.OPENAI_API_KEY ? new OpenAiImageGen() : new SimulatedImageGen();
}

/**
 * Instrucción para el generador a partir de los datos del producto. Los datos del comercio se tratan
 * como descripción (se recortan y limpian); se pide una foto de catálogo sin texto ni logotipos para
 * no imitar marcas registradas.
 */
export function productImagePrompt(p: { name: string; category?: string | null; description?: string | null; attributes?: string[] }): string {
  const clean = (s: string | null | undefined, n: number) => (s ?? '').replace(/[\r\n<>{}`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const parts = [
    `Fotografía profesional de producto para un catálogo de tienda en línea: ${clean(p.name, 120)}.`,
    p.category ? `Categoría: ${clean(p.category, 40)}.` : '',
    p.attributes?.length ? `Características: ${clean(p.attributes.join(', '), 120)}.` : '',
    p.description ? `Descripción: ${clean(p.description, 300)}.` : '',
    'Un solo producto centrado, fondo blanco limpio, iluminación de estudio suave, sombra sutil, alta nitidez, vista frontal en tres cuartos.',
    'Sin texto, sin letras, sin logotipos ni marcas visibles, sin personas, sin marcas de agua.',
  ];
  return parts.filter(Boolean).join(' ');
}

/**
 * Instrucción para imágenes de la tienda (portada, banners, galería). Los datos del comercio se
 * limpian y se tratan como descripción; se pide una foto publicitaria sin texto, logotipos, marcas ni
 * personas reconocibles (no imita marcas registradas ni inventa clientes).
 */
export function storeImagePrompt(p: { storeName: string; businessType?: string | null; description?: string | null; label?: string | null; kind: 'hero' | 'banner' | 'gallery' }): string {
  const clean = (s: string | null | undefined, n: number) => (s ?? '').replace(/[\r\n<>{}`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const what = p.kind === 'hero' ? 'Imagen de portada amplia para una tienda en línea' : p.kind === 'banner' ? 'Imagen promocional para un banner de una tienda en línea' : 'Fotografía de ambiente para la galería de una tienda en línea';
  return [
    `${what} colombiana${p.businessType ? ` (tipo de negocio: ${clean(p.businessType, 40)})` : ''}.`,
    p.description ? `Estilo y productos del negocio: ${clean(p.description, 300)}.` : '',
    p.label ? `Tema: ${clean(p.label, 120)}.` : '',
    'Fotografía profesional, composición limpia con espacio libre para texto, iluminación natural, colores armoniosos.',
    'Sin texto, sin letras, sin logotipos ni marcas visibles, sin personas reconocibles, sin marcas de agua.',
  ]
    .filter(Boolean)
    .join(' ');
}
