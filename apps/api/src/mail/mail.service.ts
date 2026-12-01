import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { env } from '../config/env';

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  /** Últimos correos (solo en pruebas) para verificar flujos sin SMTP. */
  readonly outbox: Array<{ to: string; subject: string; text: string; attachments?: string[] }> = [];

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

  async send(to: string, subject: string, text: string, actionUrl?: string, actionLabel?: string) {
    if (env().NODE_ENV === 'test') {
      this.outbox.push({ to, subject, text: actionUrl ? `${text}\n${actionUrl}` : text });
      return;
    }
    const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:auto;padding:24px">
      <h2 style="color:#4f46e5">VendeYa</h2><p>${escapeHtml(text)}</p>
      ${actionUrl ? `<p><a href="${escapeHtml(actionUrl)}" style="background:#4f46e5;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none">${escapeHtml(actionLabel ?? 'Continuar')}</a></p>` : ''}
      <p style="color:#6b7280;font-size:12px">Si no solicitaste esto, ignora este correo.</p></div>`;
    try {
      await this.transporter.sendMail({ from: env().MAIL_FROM, to, subject, text: actionUrl ? `${text}\n${actionUrl}` : text, html });
    } catch (e) {
      this.logger.warn(`No se pudo enviar correo: ${(e as Error).message}`);
    }
  }

  /** Correo con adjuntos (factura electrónica: PDF + XML). Lanza si el SMTP falla, para informar al usuario. */
  async sendWithAttachments(to: string, subject: string, text: string, attachments: Array<{ filename: string; content: Buffer; contentType: string }>) {
    if (env().NODE_ENV === 'test') {
      this.outbox.push({ to, subject, text, attachments: attachments.map((a) => a.filename) });
      return;
    }
    const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">${text
      .split('\n')
      .map((l) => `<p style="margin:0 0 8px">${escapeHtml(l)}</p>`)
      .join('')}</div>`;
    await this.transporter.sendMail({ from: env().MAIL_FROM, to, subject, text, html, attachments });
  }
}
