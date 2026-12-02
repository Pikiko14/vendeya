import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Role } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import { detectType, processImage } from '../storage/images';
import type { StorageService } from '../storage/storage.service';

/** Registran y pagan compras, gastos y pagos. */
export const WRITE_ROLES: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT'];
/** Consultan compras, cuentas por pagar e informes. */
export const READ_ROLES: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'];
/** Ven las compras (el bodeguero, sin costos) y confirman la recepción de la mercancía. */
export const VIEW_ROLES: Role[] = [...READ_ROLES, 'WAREHOUSE'];
export const RECEIVE_ROLES: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'WAREHOUSE'];
/** Caja menor: además, el responsable del fondo (cualquier rol). */
export const PETTY_ROLES: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY', 'WAREHOUSE', 'CASHIER', 'SELLER'];

export const conflict = (message: string, code: string, details?: Record<string, unknown>): never => {
  throw new ConflictException({ message, code, ...(details ? { details } : {}) });
};
export const badRequest = (message: string | string[], code: string): never => {
  throw new BadRequestException({ message, code });
};
export const notFound = (message: string, code: string): never => {
  throw new NotFoundException({ message, code });
};

export type Attachment = { key: string; name: string; contentType: string; uploadedAt: string };

/** XML de factura electrónica: texto UTF-8 que empieza por "<" (se guarda tal cual, nunca se interpreta aquí). */
function looksLikeXml(buf: Buffer) {
  let s = buf.subarray(0, 256).toString('utf8');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  s = s.trimStart();
  return s.startsWith('<?xml') || /^<[A-Za-z]/.test(s);
}

/**
 * Pipeline seguro de adjuntos: tipo por magic bytes (nunca por extensión), imágenes re-codificadas a
 * WebP (sin EXIF), PDF y XML tal cual (máx. 5 MB) en almacenamiento privado.
 */
export async function storeAttachment(storage: StorageService, merchantId: string, folder: string, file: Express.Multer.File | undefined, allowXml: boolean): Promise<Attachment> {
  if (!file?.buffer?.length) badRequest(allowXml ? 'Adjunta la factura (PDF o XML) o una foto (JPG, PNG, WebP)' : 'Adjunta una foto (JPG, PNG, WebP) o un PDF', 'FILE_REQUIRED');
  const buf = file!.buffer;
  if (buf.length > 5 * 1024 * 1024) badRequest('El archivo supera 5 MB', 'FILE_TOO_LARGE');
  const name = String(file!.originalname ?? 'soporte').replace(/[^\w .()-]/g, '').slice(0, 80) || 'soporte';
  const type = detectType(buf);
  const uploadedAt = new Date().toISOString();
  if (type === 'pdf') {
    const key = `m/${merchantId}/${folder}/${randomUUID()}.pdf`;
    await storage.put(key, buf, 'application/pdf');
    return { key, name, contentType: 'application/pdf', uploadedAt };
  }
  if (type === 'jpeg' || type === 'png' || type === 'webp') {
    const img = await processImage(buf, 1600);
    const key = `m/${merchantId}/${folder}/${randomUUID()}.webp`;
    await storage.put(key, img.main, 'image/webp');
    return { key, name, contentType: 'image/webp', uploadedAt };
  }
  if (allowXml && !type && looksLikeXml(buf)) {
    const key = `m/${merchantId}/${folder}/${randomUUID()}.xml`;
    await storage.put(key, buf, 'application/xml');
    return { key, name, contentType: 'application/xml', uploadedAt };
  }
  return badRequest(allowXml ? 'Formato no permitido: sube un PDF, un XML o una foto (JPG, PNG, WebP)' : 'Formato no permitido: sube una foto (JPG, PNG, WebP) o un PDF', 'FILE_TYPE');
}

export async function signAttachments(storage: StorageService, list: unknown) {
  return Promise.all(((list ?? []) as Attachment[]).map(async (a) => ({ name: a.name, contentType: a.contentType, uploadedAt: a.uploadedAt, url: await storage.signedUrl(a.key, 'private').catch(() => null) })));
}
