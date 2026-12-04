/**
 * Plantilla de correo de VendeYa: HTML con tablas y estilos en línea (compatible con Gmail, Outlook y
 * celulares), versión de texto plano equivalente y todo el contenido escapado (sin HTML del usuario).
 */

export type EmailContent = {
  /** Texto corto que los buzones muestran junto al asunto. */
  preheader?: string;
  /** Título grande del correo. */
  title: string;
  /** Saludo opcional ("Hola Ana,"). */
  greeting?: string;
  /** Párrafos del mensaje, en lenguaje sencillo. */
  paragraphs: string[];
  /** Datos clave en una tarjeta (número, valor, fecha…). */
  details?: Array<{ label: string; value: string }>;
  /** Botón principal. */
  action?: { url: string; label: string };
  /** Aviso destacado (por ejemplo, vencimiento). */
  callout?: { tone: 'info' | 'warning'; text: string };
  /** Texto pequeño bajo el botón (seguridad, vencimiento del enlace…). */
  note?: string;
  /** Comercio que envía el correo a su cliente ("Enviado por Tienda X a través de VendeYa"). */
  sender?: string;
};

const BRAND = '#4f46e5';
const BRAND_DARK = '#3730a3';
const INK = '#111827';
const MUTED = '#6b7280';
const LINE = '#e5e7eb';
const BG = '#f4f5fb';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Solo enlaces http(s); cualquier otra cosa se descarta. */
function safeUrl(url: string) {
  return /^https?:\/\//i.test(url) ? url : '';
}

export function renderEmailText(c: EmailContent): string {
  const lines: string[] = [c.title, ''];
  if (c.greeting) lines.push(c.greeting, '');
  for (const p of c.paragraphs) lines.push(p, '');
  if (c.callout) lines.push(c.callout.text, '');
  if (c.details?.length) {
    for (const d of c.details) lines.push(`${d.label}: ${d.value}`);
    lines.push('');
  }
  const url = c.action ? safeUrl(c.action.url) : '';
  if (url) lines.push(`${c.action!.label}: ${url}`, '');
  if (c.note) lines.push(c.note, '');
  lines.push(c.sender ? `Enviado por ${c.sender} a través de VendeYa.` : 'Equipo VendeYa');
  return lines.join('\n').trim();
}

export function renderEmailHtml(c: EmailContent, opts: { year?: number; siteUrl?: string } = {}): string {
  const e = escapeHtml;
  const year = opts.year ?? new Date().getFullYear();
  const site = opts.siteUrl ? safeUrl(opts.siteUrl) : '';
  const url = c.action ? safeUrl(c.action.url) : '';

  const paragraphs = c.paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${INK}">${e(p)}</p>`).join('');

  const callout = c.callout
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px"><tr><td style="background:${c.callout.tone === 'warning' ? '#fffbeb' : '#eef2ff'};border-left:4px solid ${c.callout.tone === 'warning' ? '#f59e0b' : BRAND};border-radius:8px;padding:12px 14px;font-size:14px;line-height:1.5;color:${INK}">${e(c.callout.text)}</td></tr></table>`
    : '';

  const details = c.details?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 20px;border:1px solid ${LINE};border-radius:12px;border-collapse:separate;background:#fafafa">${c.details
        .map(
          (d, i) =>
            `<tr><td style="padding:11px 16px;font-size:13px;color:${MUTED};${i ? `border-top:1px solid ${LINE};` : ''}width:42%">${e(d.label)}</td><td style="padding:11px 16px;font-size:14px;font-weight:600;color:${INK};text-align:right;word-break:break-all;${i ? `border-top:1px solid ${LINE};` : ''}">${e(d.value)}</td></tr>`,
        )
        .join('')}</table>`
    : '';

  const button = url
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 18px"><tr><td style="border-radius:10px;background:${BRAND}"><a href="${e(url)}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px">${e(c.action!.label)}</a></td></tr></table>
       <p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:${MUTED}">¿El botón no funciona? Copia y pega este enlace en tu navegador:<br><a href="${e(url)}" style="color:${BRAND};word-break:break-all">${e(url)}</a></p>`
    : '';

  const note = c.note ? `<p style="margin:6px 0 0;font-size:13px;line-height:1.5;color:${MUTED}">${e(c.note)}</p>` : '';
  const senderLine = c.sender
    ? `Enviado por <strong style="color:${INK}">${e(c.sender)}</strong> a través de VendeYa.`
    : 'Gestiona tu negocio y vende por WhatsApp con VendeYa.';

  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${e(c.title)}</title></head>
<body style="margin:0;padding:0;background:${BG};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${BG}">${e(c.preheader ?? c.paragraphs[0] ?? c.title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};font-family:${FONT}"><tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
    <tr><td style="padding:0 4px 16px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:34px;height:34px;background:${BRAND};border-radius:9px;text-align:center;vertical-align:middle;font-size:18px;font-weight:800;color:#ffffff;line-height:34px">V</td>
        <td style="padding-left:10px;font-size:18px;font-weight:700;color:${INK};letter-spacing:-0.2px">VendeYa</td>
      </tr></table>
    </td></tr>
    <tr><td style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(17,24,39,.06);border:1px solid ${LINE}">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="height:6px;background:${BRAND};background-image:linear-gradient(90deg,${BRAND},${BRAND_DARK},#7c3aed);font-size:0;line-height:0">&nbsp;</td></tr></table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:30px 30px 26px">
        <h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;font-weight:700;color:${INK}">${e(c.title)}</h1>
        ${c.greeting ? `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${INK}">${e(c.greeting)}</p>` : ''}
        ${paragraphs}${callout}${details}${button}${note}
      </td></tr></table>
    </td></tr>
    <tr><td style="padding:18px 8px 0;text-align:center;font-size:12px;line-height:1.6;color:${MUTED}">
      ${senderLine}<br>
      ${site ? `<a href="${e(site)}" style="color:${MUTED};text-decoration:underline">${e(site.replace(/^https?:\/\//, ''))}</a> · ` : ''}© ${year} VendeYa · Hecho en Colombia
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}
