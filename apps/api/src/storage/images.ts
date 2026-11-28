import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { LIMITS } from '@vendeya/shared';

export type DetectedType = 'jpeg' | 'png' | 'webp' | 'gif' | 'pdf' | 'ogg' | 'mp4' | null;

/** Detección por magic bytes (nunca por extensión ni por Content-Type del cliente). */
export function detectType(buf: Buffer): DetectedType {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a') return 'gif';
  if (buf.toString('ascii', 0, 5) === '%PDF-') return 'pdf';
  if (buf.toString('ascii', 0, 4) === 'OggS') return 'ogg';
  if (buf.toString('ascii', 4, 8) === 'ftyp') return 'mp4';
  return null;
}

export type ProcessedImage = {
  main: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
  blurDataUrl: string;
};

/**
 * Re-procesa la imagen con sharp: decodifica y re-codifica a WebP (elimina EXIF/GPS y cualquier
 * payload oculto), limita dimensiones (anti "decompression bomb") y genera miniatura y blur-up.
 */
export async function processImage(input: Buffer, maxSide = 1600): Promise<ProcessedImage> {
  if (input.length > LIMITS.maxImageBytes) throw new BadRequestException('La imagen supera 5 MB');
  const type = detectType(input);
  if (!type || !['jpeg', 'png', 'webp', 'gif'].includes(type)) {
    throw new BadRequestException('Formato no permitido. Usa JPG, PNG o WebP.');
  }
  try {
    const base = sharp(input, { limitInputPixels: 40_000_000, failOn: 'error' }).rotate();
    const meta = await base.metadata();
    if (!meta.width || !meta.height) throw new Error('sin dimensiones');
    const main = await base
      .clone()
      .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });
    const thumb = await base.clone().resize({ width: 480, height: 480, fit: 'cover' }).webp({ quality: 72 }).toBuffer();
    const tiny = await base.clone().resize({ width: 16, height: 16, fit: 'inside' }).webp({ quality: 30 }).toBuffer();
    return {
      main: main.data,
      thumb,
      width: main.info.width,
      height: main.info.height,
      blurDataUrl: `data:image/webp;base64,${tiny.toString('base64')}`,
    };
  } catch {
    throw new BadRequestException('No pudimos procesar la imagen');
  }
}
