import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { env } from '../config/env';
import { BRAND_LOGO_CID, renderEmailHtml, renderEmailText, type EmailContent } from './email-template';

export type { EmailContent } from './email-template';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  /** Últimos correos (solo en pruebas) para verificar flujos sin SMTP. */
  readonly outbox: Array<{ to: string; subject: string; text: string; html: string; attachments?: string[] }> = [];

  constructor() {
    const e = env();
    this.transporter = nodemailer.createTransport({
      host: e.SMTP_HOST,
      port: e.SMTP_PORT,
      secure: e.SMTP_PORT === 465,
      auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASS } : undefined,
      connectionTimeout: 5000,
    });
  }

  private render(content: EmailContent) {
    const e = env();
    return { text: renderEmailText(content), html: renderEmailHtml(content, { siteUrl: e.PUBLIC_DOMAIN ? `https://${e.PUBLIC_DOMAIN}` : undefined }) };
  }

  /** Logo del comercio adjunto en línea (cid), para que se vea aunque pasen meses. */
  private inline(content: EmailContent) {
    return content.brand?.logo ? [{ filename: 'logo.png', content: content.brand.logo, contentType: 'image/png', cid: BRAND_LOGO_CID, contentDisposition: 'inline' as const }] : [];
  }

  /** Correo con la plantilla de VendeYa. No lanza: si el SMTP falla, solo registra el aviso. */
  async send(to: string, subject: string, content: EmailContent) {
    const { text, html } = this.render(content);
    if (env().NODE_ENV === 'test') {
      this.outbox.push({ to, subject, text, html });
      return;
    }
    try {
      await this.transporter.sendMail({ from: env().MAIL_FROM, to, subject, text, html, attachments: this.inline(content) });
    } catch (e) {
      this.logger.warn(`No se pudo enviar correo: ${(e as Error).message}`);
    }
  }

  /** Correo con adjuntos (factura electrónica, certificados). Lanza si el SMTP falla, para informar al usuario. */
  async sendWithAttachments(to: string, subject: string, content: EmailContent, attachments: Array<{ filename: string; content: Buffer; contentType: string }>) {
    const { text, html } = this.render(content);
    if (env().NODE_ENV === 'test') {
      this.outbox.push({ to, subject, text, html, attachments: attachments.map((a) => a.filename) });
      return;
    }
    await this.transporter.sendMail({ from: env().MAIL_FROM, to, subject, text, html, attachments: [...this.inline(content), ...attachments] });
  }
}
