/**
 * Resaltado de sintaxis mínimo para el editor de CSS personalizado (sin dependencias).
 * No valida nada: solo colorea. La validación real es `sanitizeStoreCss` (panel) y el API.
 */

export type CssTokenKind = 'comment' | 'string' | 'atrule' | 'selector' | 'property' | 'value' | 'number' | 'color' | 'function' | 'important' | 'punct' | 'space';
export interface CssToken {
  kind: CssTokenKind;
  text: string;
}

const PUNCT = new Set(['{', '}', ';', ':', ',', '(', ')']);

/** Divide el CSS en tokens. Concatenar los `text` devuelve exactamente la fuente. */
export function tokenizeCss(src: string): CssToken[] {
  const out: CssToken[] = [];
  const push = (kind: CssTokenKind, text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.kind === kind && (kind === 'space' || kind === 'selector')) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  let depth = 0;
  let inValue = false;
  /** ¿El texto que sigue es una declaración (llega a `:` antes que a `{`) o un selector? */
  const declarationAhead = (from: number) => {
    for (let j = from; j < src.length; j++) {
      const c = src[j];
      if (c === '{') return false;
      if (c === ';' || c === '}') return true;
    }
    return true;
  };
  let blockIsDecl = false;
  while (i < src.length) {
    const c = src[i]!;
    const rest = src.slice(i);
    if (rest.startsWith('/*')) {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? src.length : end + 2;
      push('comment', src.slice(i, stop));
      i = stop;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      push('string', src.slice(i, Math.min(j + 1, src.length)));
      i = Math.min(j + 1, src.length);
      continue;
    }
    if (/\s/.test(c)) {
      const m = /^\s+/.exec(rest)!;
      push('space', m[0]);
      i += m[0].length;
      continue;
    }
    if (PUNCT.has(c)) {
      if (c === '{') {
        depth++;
        inValue = false;
      } else if (c === '}') {
        depth = Math.max(0, depth - 1);
        inValue = false;
      } else if (c === ';') inValue = false;
      else if (c === ':' && depth > 0 && blockIsDecl && !inValue) inValue = true;
      push('punct', c);
      i++;
      if (c === '{' || c === '}' || c === ';') blockIsDecl = depth > 0 && declarationAhead(i);
      continue;
    }
    if (c === '@') {
      const m = /^@[\w-]+/.exec(rest);
      const t = m ? m[0] : '@';
      push('atrule', t);
      i += t.length;
      continue;
    }
    if (c === '!' && /^!\s*important/i.test(rest)) {
      const m = /^!\s*important/i.exec(rest)!;
      push('important', m[0]);
      i += m[0].length;
      continue;
    }
    if (inValue) {
      let m = /^#[0-9a-fA-F]{3,8}\b/.exec(rest);
      if (m) {
        push('color', m[0]);
        i += m[0].length;
        continue;
      }
      m = /^-?(\d+\.?\d*|\.\d+)(%|[a-zA-Z]+)?/.exec(rest);
      if (m) {
        push('number', m[0]);
        i += m[0].length;
        continue;
      }
      m = /^-?[a-zA-Z_][\w-]*(?=\()/.exec(rest);
      if (m) {
        push('function', m[0]);
        i += m[0].length;
        continue;
      }
      m = /^[^\s{};:,()"'!/]+/.exec(rest);
      const t = m ? m[0] : c;
      push('value', t);
      i += t.length;
      continue;
    }
    if (depth > 0 && blockIsDecl) {
      const m = /^[^\s{};:]+/.exec(rest);
      const t = m ? m[0] : c;
      push('property', t);
      i += t.length;
      continue;
    }
    const m = /^[^\s{};,"'/@]+/.exec(rest);
    const t = m ? m[0] : c;
    push('selector', t);
    i += t.length;
  }
  return out;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** HTML escapado con <span class="tk-…"> por token (para la capa de resaltado). */
export function highlightCss(src: string): string {
  return tokenizeCss(src)
    .map((t) => (t.kind === 'space' ? esc(t.text) : `<span class="tk-${t.kind}">${esc(t.text)}</span>`))
    .join('');
}

/** Tamaño en bytes (UTF-8), el mismo que limita el API. */
export const cssBytes = (src: string) => new TextEncoder().encode(src).length;

/** Posición (índice en el texto) del inicio de una línea/columna (1-based). */
export function offsetOf(src: string, line: number, column = 1): number {
  let off = 0;
  for (let l = 1; l < line; l++) {
    const nl = src.indexOf('\n', off);
    if (nl === -1) return src.length;
    off = nl + 1;
  }
  const lineEnd = src.indexOf('\n', off);
  const max = lineEnd === -1 ? src.length : lineEnd;
  return Math.min(off + Math.max(0, column - 1), max);
}

/** Ejemplos copiables para el panel de ayuda. */
export const CSS_EXAMPLES: { title: string; code: string }[] = [
  {
    title: 'Redondear las tarjetas de producto',
    code: '.vy-card {\n  border-radius: 20px;\n  overflow: hidden;\n}',
  },
  {
    title: 'Cambiar el color de los precios',
    code: '.vy-card .tabular-nums {\n  color: #e11d48;\n  font-weight: 700;\n}',
  },
  {
    title: 'Botones con sombra',
    code: '.vy-btn {\n  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);\n  transition: transform 0.2s ease;\n}\n.vy-btn:hover {\n  transform: translateY(-2px);\n}',
  },
];
