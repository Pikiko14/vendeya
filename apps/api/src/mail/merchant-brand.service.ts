import { Injectable, Logger } from '@nestjs/common';
import { themeTokensSchema } from '@vendeya/shared';
import sharp from 'sharp';
import { env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import type { EmailBrand } from './email-template';

/**
 * Marca del comercio para los correos que envía a sus clientes (facturas, certificados, invitaciones):
 * logo (PNG pequeño en línea), nombre, color de su tienda, datos de contacto y enlace a la tienda.
 * Se lee con el tenant actual (prisma.db): llamar dentro del contexto del comercio.
 */
@Injectable()
export class MerchantBrandService {
  private readonly logger = new Logger(MerchantBrandService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async current(opts: { name?: string; legalId?: string | null } = {}): Promise<EmailBrand | undefined> {
    try {
      const m = await this.prisma.db.merchant.findFirst({
        select: { name: true, slug: true, logoKey: true, legalIdType: true, legalId: true, city: true, phone: true, whatsappPhone: true, email: true, customDomain: true, customDomainVerified: true },
      });
      if (!m) return undefined;
      const theme = await this.prisma.db.storeTheme.findFirst({ select: { tokens: true } }).catch(() => null);
      const tokens = themeTokensSchema.safeParse(theme?.tokens ?? {});
      const legalId = opts.legalId ?? (m.legalId ? `${m.legalIdType} ${m.legalId}` : null);
      const phone = m.whatsappPhone || m.phone;
      const host = m.customDomain && m.customDomainVerified ? m.customDomain : `${m.slug}.${env().PUBLIC_DOMAIN}`;
      return {
        name: opts.name ?? m.name,
        logo: await this.logoPng(m.logoKey),
        color: tokens.success ? tokens.data.primary : undefined,
        lines: [legalId, m.city, phone ? `Tel. ${phone}` : null, m.email].filter((x): x is string => !!x).slice(0, 4),
        link: { url: `https://${host}`, label: 'Visita nuestra tienda' },
      };
    } catch (e) {
      this.logger.warn(`No se pudo armar la marca del comercio: ${(e as Error).message}`);
      return undefined;
    }
  }

  /** Logo a PNG de 96 px de alto (los clientes de correo no siempre muestran WebP). */
  private async logoPng(key: string | null): Promise<Buffer | undefined> {
    if (!key) return undefined;
    const data = await this.storage.get(key).catch(() => null);
    if (!data || data.length > 5 * 1024 * 1024) return undefined;
    return sharp(data, { limitInputPixels: 25_000_000 })
      .resize({ height: 96, width: 360, fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 9 })
      .toBuffer()
      .catch(() => undefined);
  }
}
