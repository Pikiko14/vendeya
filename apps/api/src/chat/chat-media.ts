import { BadRequestException } from '@nestjs/common';
import { spawn } from 'node:child_process';
import sharp from 'sharp';
import { detectType } from '../storage/images';

/** Adjunto listo para WhatsApp: fotos en JPEG y audios en OGG/Opus (nota de voz) cuando se puede. */
export type PreparedMedia = { kind: 'image'; data: Buffer; mime: 'image/jpeg'; ext: 'jpg' } | { kind: 'audio'; data: Buffer; mime: string; ext: string; voice: boolean };

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // límite de WhatsApp para imágenes
export const MAX_AUDIO_BYTES = 16 * 1024 * 1024; // límite de WhatsApp para audio

type AudioType = 'ogg' | 'mp4' | 'mp3' | 'webm' | 'wav' | 'aac' | 'amr';

/** Tipo de audio por su firma (magic bytes), nunca por la extensión o el Content-Type del cliente. */
export function detectAudio(buf: Buffer): AudioType | null {
  if (buf.length < 12) return null;
  if (buf.toString('ascii', 0, 4) === 'OggS') return 'ogg';
  if (buf.toString('ascii', 4, 8) === 'ftyp') return 'mp4';
  if (buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1]! & 0xe6) === 0xe2)) return 'mp3';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (buf[0] === 0xff && (buf[1]! & 0xf6) === 0xf0) return 'aac';
  if (buf.toString('ascii', 0, 6) === '#!AMR\n') return 'amr';
  return null;
}

/** Convierte cualquier audio a nota de voz OGG/Opus mono (formato que WhatsApp muestra como nota de voz). */
export function toVoiceOgg(input: Buffer, timeoutMs = 30_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-t', '600', '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', '-application', 'voip', '-f', 'ogg', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let size = 0;
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d: Buffer) => {
      size += d.length;
      if (size > MAX_AUDIO_BYTES) p.kill('SIGKILL');
      else out.push(d);
    });
    p.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && size > 0 && size <= MAX_AUDIO_BYTES) resolve(Buffer.concat(out));
      else reject(new Error(`ffmpeg terminó con código ${code}`));
    });
    p.stdin.on('error', () => undefined);
    p.stdin.end(input);
  });
}

const AUDIO_MIME: Record<AudioType, string> = { ogg: 'audio/ogg', mp4: 'audio/mp4', mp3: 'audio/mpeg', webm: 'audio/webm', wav: 'audio/wav', aac: 'audio/aac', amr: 'audio/amr' };
const PASS_THROUGH: AudioType[] = ['ogg', 'mp4', 'mp3', 'aac', 'amr']; // formatos que WhatsApp acepta tal cual

/** Valida y prepara una foto o un audio que envía un asesor. */
export async function prepareAgentMedia(file: Buffer): Promise<PreparedMedia> {
  const img = detectType(file);
  if (img === 'jpeg' || img === 'png' || img === 'webp') {
    if (file.length > 15 * 1024 * 1024) throw new BadRequestException('La foto pesa demasiado (máximo 15 MB).');
    const data = await sharp(file, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    if (data.length > MAX_IMAGE_BYTES) throw new BadRequestException('La foto pesa demasiado para WhatsApp (máximo 5 MB).');
    return { kind: 'image', data, mime: 'image/jpeg', ext: 'jpg' };
  }
  const audio = detectAudio(file);
  if (!audio) throw new BadRequestException('Solo puedes enviar fotos (JPG, PNG o WebP) o audios (nota de voz, MP3, M4A u OGG).');
  if (file.length > MAX_AUDIO_BYTES) throw new BadRequestException('El audio pesa demasiado (máximo 16 MB).');
  try {
    return { kind: 'audio', data: await toVoiceOgg(file), mime: 'audio/ogg', ext: 'ogg', voice: true };
  } catch {
    // Sin conversión disponible: se envía tal cual si WhatsApp acepta el formato.
    if (PASS_THROUGH.includes(audio)) return { kind: 'audio', data: file, mime: AUDIO_MIME[audio], ext: audio === 'mp4' ? 'm4a' : audio, voice: audio === 'ogg' };
    throw new BadRequestException('No pudimos procesar ese audio. Intenta grabarlo de nuevo o envía un MP3.');
  }
}

/** Adjuntos que envían los clientes (fotos, stickers, audios, videos y documentos). */
export const MAX_INBOUND_BYTES = 16 * 1024 * 1024;
export type InboundKind = 'IMAGE' | 'STICKER' | 'AUDIO' | 'VIDEO' | 'DOCUMENT';
export type InboundHint = { kind?: InboundKind; mime?: string | null; filename?: string | null };
export type PreparedInbound = { type: InboundKind; data: Buffer; mime: string; ext: string; filename?: string };

const DOC_TYPES: Record<string, { mime: string; ext: string }> = {
  pdf: { mime: 'application/pdf', ext: 'pdf' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: 'pptx' },
  doc: { mime: 'application/msword', ext: 'doc' },
  xls: { mime: 'application/vnd.ms-excel', ext: 'xls' },
  txt: { mime: 'text/plain', ext: 'txt' },
  csv: { mime: 'text/csv', ext: 'csv' },
};

/** Nombre de archivo seguro para mostrar (sin rutas ni caracteres de control). */
export function safeFilename(name?: string | null): string | undefined {
  const n = (name ?? '').split(/[\\/]/).pop()!.replace(/[\u0000-\u001f<>:"|?*]/g, '').trim().slice(0, 120);
  return n || undefined;
}

/** Tipo de documento por su firma (y la extensión solo para distinguir formatos de Office o texto). */
function detectDocument(buf: Buffer, filename?: string): keyof typeof DOC_TYPES | null {
  const ext = (filename ?? '').toLowerCase().split('.').pop() ?? '';
  if (buf.toString('ascii', 0, 5) === '%PDF-') return 'pdf';
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return ext === 'xlsx' ? 'xlsx' : ext === 'pptx' ? 'pptx' : 'docx';
  if (buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return ext === 'xls' ? 'xls' : 'doc';
  if ((ext === 'txt' || ext === 'csv') && !buf.subarray(0, 4096).includes(0)) return ext;
  return null;
}

/**
 * Valida un adjunto entrante por su firma (nunca por lo que diga el remitente): fotos y stickers pasan a
 * WebP; audios y videos se guardan tal cual; documentos solo PDF, Office, TXT y CSV. Lo demás se descarta
 * (el mensaje queda registrado con su texto).
 */
export function classifyInbound(buf: Buffer, hint: InboundHint = {}): Omit<PreparedInbound, 'data'> & { needsImage?: boolean } | null {
  if (!buf?.length || buf.length > MAX_INBOUND_BYTES) return null;
  const img = detectType(buf);
  if (img === 'jpeg' || img === 'png' || img === 'webp' || img === 'gif') return { type: hint.kind === 'STICKER' ? 'STICKER' : 'IMAGE', mime: 'image/webp', ext: 'webp', needsImage: true };
  const audio = detectAudio(buf);
  const hintVideo = hint.kind === 'VIDEO' || (hint.mime ?? '').startsWith('video/');
  if (audio === 'mp4' && hintVideo) return { type: 'VIDEO', mime: 'video/mp4', ext: 'mp4' };
  if (audio && audio !== 'webm' && audio !== 'wav') {
    const ext = audio === 'mp4' ? 'm4a' : audio;
    return { type: 'AUDIO', mime: audio === 'mp4' ? 'audio/mp4' : audio === 'mp3' ? 'audio/mpeg' : `audio/${audio}`, ext };
  }
  if (audio === 'webm' && hintVideo) return { type: 'VIDEO', mime: 'video/webm', ext: 'webm' };
  const doc = detectDocument(buf, hint.filename ?? undefined);
  if (doc) return { type: 'DOCUMENT', ...DOC_TYPES[doc], filename: safeFilename(hint.filename) };
  return null;
}
