import * as csstree from 'css-tree';

/**
 * CSS personalizado de la tienda (planes Pro y Distribuidor), saneado con un parser real (css-tree).
 *
 * Reglas (todo lo que no está permitido se RECHAZA con error por línea; nada se "arregla" en silencio):
 *  - Solo reglas de estilo, @media, @supports y @keyframes. Prohibidos @import, @font-face, @charset,
 *    @namespace, @page, @layer y cualquier otra regla @.
 *  - Todos los selectores quedan con el prefijo `.vy-store` (alcance de la tienda). Se rechazan :root,
 *    html, body, :host y `*` solo.
 *  - Lista blanca de propiedades y de funciones. `position: fixed` prohibido. `url()` solo hacia el
 *    origen de imágenes de la tienda. Sin `expression()`, `behavior`, `-moz-binding`, `<`, `>` en textos
 *    ni escapes con `\` (evitan ofuscar nombres prohibidos y cerrar la etiqueta <style>).
 *  - Máximo 10 KB de entrada.
 * La función es pura y se usa igual en el API (al guardar/publicar), el panel (errores en vivo) y el
 * catálogo (re-sanea todo CSS antes de inyectarlo: defensa en profundidad).
 */

export const CUSTOM_CSS_MAX_BYTES = 10 * 1024;
export const STORE_SCOPE_CLASS = 'vy-store';

export interface CssIssue {
  line: number;
  column: number;
  message: string;
}
export interface SanitizeCssResult {
  ok: boolean;
  /** CSS normalizado y con alcance (vacío si hubo errores). */
  css: string;
  errors: CssIssue[];
}

const ALLOWED_PROPERTIES = new Set([
  'color', 'opacity', 'background', 'background-color', 'background-image', 'background-size', 'background-position', 'background-repeat',
  'background-clip', 'background-origin', 'background-attachment', 'background-blend-mode', 'mix-blend-mode',
  'font', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'font-stretch', 'line-height', 'letter-spacing', 'word-spacing',
  'text-align', 'text-transform', 'text-decoration', 'text-decoration-color', 'text-decoration-line', 'text-decoration-style', 'text-decoration-thickness',
  'text-underline-offset', 'text-shadow', 'text-overflow', 'text-wrap', 'white-space', 'word-break', 'overflow-wrap', 'hyphens', 'vertical-align', 'text-indent',
  'border', 'border-width', 'border-style', 'border-color', 'border-top', 'border-right', 'border-bottom', 'border-left',
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
  'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
  'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius',
  'outline', 'outline-width', 'outline-style', 'outline-color', 'outline-offset', 'box-shadow',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'padding-inline', 'padding-block',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'margin-inline', 'margin-block',
  'width', 'min-width', 'max-width', 'height', 'min-height', 'max-height', 'aspect-ratio', 'box-sizing',
  'display', 'gap', 'row-gap', 'column-gap', 'flex', 'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'flex-flow', 'order',
  'align-items', 'align-self', 'align-content', 'justify-content', 'justify-items', 'justify-self', 'place-items', 'place-content', 'place-self',
  'grid-template-columns', 'grid-template-rows', 'grid-template-areas', 'grid-column', 'grid-row', 'grid-area', 'grid-auto-flow', 'grid-auto-rows', 'grid-auto-columns',
  'position', 'top', 'right', 'bottom', 'left', 'inset', 'z-index',
  'overflow', 'overflow-x', 'overflow-y', 'visibility', 'cursor', 'pointer-events',
  'transition', 'transition-property', 'transition-duration', 'transition-timing-function', 'transition-delay',
  'transform', 'transform-origin', 'rotate', 'scale', 'translate', 'filter', 'backdrop-filter',
  'animation', 'animation-name', 'animation-duration', 'animation-timing-function', 'animation-delay', 'animation-iteration-count', 'animation-direction', 'animation-fill-mode', 'animation-play-state',
  'object-fit', 'object-position', 'list-style', 'list-style-type', 'list-style-position', 'content', 'accent-color', 'caret-color', 'isolation', 'clip-path', 'columns', 'column-count',
]);

const ALLOWED_FUNCTIONS = new Set([
  'rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color-mix', 'calc', 'min', 'max', 'clamp', 'var',
  'linear-gradient', 'radial-gradient', 'conic-gradient', 'repeating-linear-gradient', 'repeating-radial-gradient', 'repeating-conic-gradient',
  'translate', 'translatex', 'translatey', 'translate3d', 'rotate', 'rotatex', 'rotatey', 'rotatez', 'scale', 'scalex', 'scaley', 'skew', 'skewx', 'skewy', 'perspective', 'matrix',
  'cubic-bezier', 'steps', 'blur', 'brightness', 'contrast', 'drop-shadow', 'grayscale', 'hue-rotate', 'invert', 'saturate', 'sepia', 'opacity',
  'repeat', 'minmax', 'fit-content', 'circle', 'ellipse', 'inset', 'polygon',
]);

const ALLOWED_ATRULES = new Set(['media', 'supports', 'keyframes']);
const FORBIDDEN_SELECTOR_TYPES = new Set(['html', 'body', 'head', 'script', 'style', 'iframe', 'object', 'embed']);
const FORBIDDEN_PSEUDO = new Set(['root', 'host', 'host-context']);

export interface SanitizeCssOptions {
  /** Origen permitido para url() (p. ej. https://<cuenta>.r2.cloudflarestorage.com). Sin él, url() está prohibido. */
  assetsOrigin?: string | null;
  scopeClass?: string;
}

/** Sanea y normaliza el CSS del comercio. Determinístico; nunca lanza (los errores van en `errors`). */
export function sanitizeStoreCss(source: string, opts: SanitizeCssOptions = {}): SanitizeCssResult {
  const errors: CssIssue[] = [];
  const scope = opts.scopeClass ?? STORE_SCOPE_CLASS;
  const fail = (message: string, line = 1, column = 1) => errors.push({ line, column, message });
  const text = String(source ?? '');
  if (!text.trim()) return { ok: true, css: '', errors };
  if (new TextEncoder().encode(text).length > CUSTOM_CSS_MAX_BYTES) {
    fail(`El CSS supera el máximo de ${CUSTOM_CSS_MAX_BYTES / 1024} KB`);
    return { ok: false, css: '', errors };
  }
  // Caracteres que permitirían cerrar <style> u ofuscar nombres prohibidos con escapes.
  const lines = text.split('\n');
  lines.forEach((l, i) => {
    const lt = l.indexOf('<');
    if (lt >= 0) fail('El carácter «<» no está permitido', i + 1, lt + 1);
    const bs = l.indexOf('\\');
    if (bs >= 0) fail('Los escapes con «\\» no están permitidos', i + 1, bs + 1);
  });
  if (errors.length) return { ok: false, css: '', errors };

  let ast: csstree.CssNode;
  try {
    ast = csstree.parse(text, {
      positions: true,
      parseValue: true,
      parseCustomProperty: false,
      onParseError: (e: { message: string; line?: number; column?: number }) => fail(`CSS inválido: ${e.message}`, e.line ?? 1, e.column ?? 1),
    });
  } catch (e) {
    fail(`CSS inválido: ${(e as Error).message}`);
    return { ok: false, css: '', errors };
  }
  if (errors.length) return { ok: false, css: '', errors };

  const pos = (n: csstree.CssNode) => ({ line: n.loc?.start.line ?? 1, column: n.loc?.start.column ?? 1 });
  const err = (n: csstree.CssNode, message: string) => {
    const p = pos(n);
    fail(message, p.line, p.column);
  };
  let assetsOrigin: string | null = null;
  if (opts.assetsOrigin) {
    try {
      assetsOrigin = new URL(opts.assetsOrigin).origin;
    } catch {
      assetsOrigin = null;
    }
  }

  const checkValue = (decl: csstree.Declaration) => {
    const prop = decl.property.toLowerCase();
    if (decl.value.type === 'Raw') {
      // Variables CSS (--x): valor sin analizar; se revisa como texto.
      const raw = decl.value.value.toLowerCase();
      if (/url\s*\(|expression\s*\(|javascript:|@import/.test(raw)) err(decl, `Valor no permitido en ${decl.property}`);
      return;
    }
    csstree.walk(decl.value, (node) => {
      if (node.type === 'Function') {
        const name = node.name.toLowerCase();
        if (!ALLOWED_FUNCTIONS.has(name)) err(node, `La función ${node.name}() no está permitida`);
      } else if (node.type === 'Url') {
        let ok = false;
        try {
          const u = new URL(node.value);
          ok = !!assetsOrigin && u.protocol === 'https:' && u.origin === assetsOrigin && !u.username && !u.password;
        } catch {
          ok = false;
        }
        if (!ok) err(node, 'url() solo puede apuntar a imágenes subidas a tu tienda');
        if (prop === 'content') err(node, 'content no puede usar url()');
      } else if (node.type === 'String') {
        if (/[<>]/.test(node.value)) err(node, 'Los textos no pueden contener «<» ni «>»');
      } else if (node.type === 'Identifier') {
        const id = node.name.toLowerCase();
        if (prop === 'position' && id === 'fixed') err(node, 'position: fixed no está permitido (podría tapar la tienda)');
        if (id.startsWith('expression')) err(node, 'expression() no está permitido');
      }
    });
    if (prop === 'z-index') {
      const v = csstree.generate(decl.value).trim();
      if (!/^-?\d{1,2}$/.test(v) || Math.abs(Number(v)) > 50) err(decl, 'z-index debe ser un entero entre -50 y 50');
    }
    if (prop === 'animation-name' || prop === 'animation') {
      const v = csstree.generate(decl.value);
      if (/\bvy-/.test(v)) err(decl, 'Los nombres de animación vy-* están reservados');
    }
  };

  const checkDeclarations = (block: csstree.Block) => {
    block.children.forEach((child) => {
      if (child.type !== 'Declaration') {
        err(child, 'Solo se permiten declaraciones dentro de una regla');
        return;
      }
      const prop = child.property.toLowerCase();
      if (!prop.startsWith('--') && !ALLOWED_PROPERTIES.has(prop)) {
        err(child, `La propiedad «${child.property}» no está permitida`);
        return;
      }
      checkValue(child);
    });
  };

  const scopeSelectorList = (list: csstree.SelectorList) => {
    list.children.forEach((sel) => {
      if (sel.type !== 'Selector') return;
      let onlyUniversal = true;
      let count = 0;
      let alreadyScoped = false;
      csstree.walk(sel, (n) => {
        if (n.type === 'TypeSelector') {
          const name = n.name.toLowerCase();
          if (FORBIDDEN_SELECTOR_TYPES.has(name)) err(n, `El selector «${n.name}» no está permitido (usa clases de tu tienda)`);
          if (name !== '*') onlyUniversal = false;
          count++;
        } else if (n.type === 'PseudoClassSelector' || n.type === 'PseudoElementSelector') {
          if (FORBIDDEN_PSEUDO.has(n.name.toLowerCase())) err(n, `:${n.name} no está permitido`);
          onlyUniversal = false;
          count++;
        } else if (n.type === 'ClassSelector' || n.type === 'IdSelector' || n.type === 'AttributeSelector') {
          onlyUniversal = false;
          count++;
          if (n.type === 'ClassSelector' && n.name === scope && count === 1) alreadyScoped = true;
        }
      });
      if (onlyUniversal && count > 0) err(sel, 'El selector «*» solo no está permitido');
      if (!alreadyScoped) {
        sel.children.prependData({ type: 'Combinator', name: ' ' } as csstree.Combinator);
        sel.children.prependData({ type: 'ClassSelector', name: scope } as csstree.ClassSelector);
      }
    });
  };

  const checkKeyframes = (atrule: csstree.Atrule) => {
    const name = atrule.prelude ? csstree.generate(atrule.prelude).trim() : '';
    if (!/^[a-zA-Z][\w-]{0,40}$/.test(name) || name.toLowerCase().startsWith('vy-')) err(atrule, 'Nombre de @keyframes inválido o reservado');
    atrule.block?.children.forEach((frame) => {
      if (frame.type !== 'Rule') return err(frame, 'Contenido de @keyframes inválido');
      checkDeclarations(frame.block);
    });
  };

  const visitList = (children: csstree.List<csstree.CssNode>, depth: number) => {
    children.forEach((node) => {
      if (node.type === 'Rule') {
        if (node.prelude.type !== 'SelectorList') return err(node, 'Selector inválido');
        scopeSelectorList(node.prelude);
        checkDeclarations(node.block);
      } else if (node.type === 'Atrule') {
        const name = node.name.toLowerCase();
        if (!ALLOWED_ATRULES.has(name)) return err(node, `@${node.name} no está permitido`);
        if (name === 'keyframes') return checkKeyframes(node);
        if (depth > 2) return err(node, 'Demasiados niveles de @media/@supports anidados');
        if (node.prelude) {
          const prelude = csstree.generate(node.prelude).toLowerCase();
          if (/url\s*\(|expression/.test(prelude)) err(node, `Condición de @${node.name} no permitida`);
        }
        if (node.block) visitList(node.block.children, depth + 1);
      } else if (node.type === 'Raw') {
        err(node, 'CSS inválido');
      }
    });
  };

  if (ast.type !== 'StyleSheet') {
    fail('CSS inválido');
    return { ok: false, css: '', errors };
  }
  visitList(ast.children, 0);
  if (errors.length) return { ok: false, css: '', errors: errors.sort((a, b) => a.line - b.line || a.column - b.column) };
  const css = csstree.generate(ast);
  // Cinturón y tirantes: el resultado jamás debe poder cerrar la etiqueta <style>.
  if (css.includes('<') || css.toLowerCase().includes('expression(')) return { ok: false, css: '', errors: [{ line: 1, column: 1, message: 'CSS no permitido' }] };
  return { ok: true, css, errors };
}
