import { describe, expect, it } from 'vitest';
import { sanitizeStoreCss } from './index';

const ASSETS = 'https://cdn.vendeloya.tech';
const ok = (css: string) => {
  const r = sanitizeStoreCss(css, { assetsOrigin: ASSETS });
  expect(r.errors, css).toEqual([]);
  return r.css;
};
const bad = (css: string, re?: RegExp) => {
  const r = sanitizeStoreCss(css, { assetsOrigin: ASSETS });
  expect(r.ok, css).toBe(false);
  expect(r.css).toBe('');
  if (re) expect(r.errors.map((e) => e.message).join(' | ')).toMatch(re);
  return r.errors;
};

describe('CSS personalizado: lo permitido se normaliza y queda con alcance', () => {
  it('prefija todos los selectores con .vy-store', () => {
    const css = ok('.product-card { border-radius: 24px; box-shadow: 0 4px 12px rgba(0,0,0,.2) }\nh1, .btn:hover { color: #ff3d00 }');
    expect(css).toBe('.vy-store .product-card{border-radius:24px;box-shadow:0 4px 12px rgba(0,0,0,.2)}.vy-store h1,.vy-store .btn:hover{color:#ff3d00}');
  });
  it('no duplica el prefijo si ya viene', () => {
    expect(ok('.vy-store .x{color:red}')).toBe('.vy-store .x{color:red}');
  });
  it('permite @media, @supports, @keyframes y variables', () => {
    const css = ok('@media (max-width: 640px) { .hero { padding: 8px } }\n@keyframes brillo { from { opacity: 0 } to { opacity: 1 } }\n.x { --mi-color: #123456; color: var(--mi-color); animation: brillo 1s }');
    expect(css).toContain('@media (max-width:640px){.vy-store .hero{padding:8px}}');
    expect(css).toContain('@keyframes brillo{from{opacity:0}to{opacity:1}}');
  });
  it('url() solo hacia el origen de imágenes de la tienda', () => {
    expect(ok(`.b { background-image: url(${ASSETS}/m/abc/store/x.webp) }`)).toContain(ASSETS);
    bad('.b { background-image: url(https://evil.example/x.png) }', /url\(\) solo/);
    bad('.b { background: url(http://cdn.vendeloya.tech/x.png) }', /url\(\) solo/);
    bad('.b { background: url(javascript:alert(1)) }'); // rechazado ya como CSS mal formado
    bad('.b { background: url("javascript:alert(1)") }', /url\(\) solo/);
    bad('.b { background: url(data:image/svg+xml;base64,PHN2Zz4=) }', /url\(\) solo/);
    bad('.b { background: url(//evil.example/x.png) }', /url\(\) solo/);
    expect(sanitizeStoreCss('.b{background:url(https://cdn.vendeloya.tech/x.webp)}').ok).toBe(false); // sin origen configurado
  });
  it('CSS vacío es válido y no genera nada', () => {
    expect(sanitizeStoreCss('   ').css).toBe('');
  });
});

describe('CSS personalizado: intentos de inyección y de salir del alcance', () => {
  it('cerrar la etiqueta <style> o inyectar HTML', () => {
    bad('</style><script>alert(1)</script>', /«<»/);
    bad('.x { content: "</style><img src=x onerror=alert(1)>" }', /«<»/);
    bad('.x::after { content: "a>b" }', /«<» ni «>»/);
  });
  it('escapes para ofuscar nombres prohibidos', () => {
    bad('.x { background: u\\72l(https://evil.example) }', /escapes/);
    bad('.x { width: e\\78pression(alert(1)) }', /escapes/);
  });
  it('expression(), behavior, -moz-binding y funciones fuera de la lista', () => {
    bad('.x { width: expression(alert(1)) }', /expression/);
    bad('.x { behavior: url(x.htc) }', /behavior/);
    bad('.x { -moz-binding: url(https://evil.example/x.xml#x) }', /-moz-binding/);
    bad('.x { background: image-set("https://evil.example/a.png" 1x) }', /image-set/);
    bad('.x { background: element(#y) }', /element/);
  });
  it('selectores globales o fuera del alcance', () => {
    bad(':root { --c-primary: 0 0 0 }', /:root/);
    bad('html { display: none }', /html/);
    bad('body, .x { color: red }', /body/);
    bad('* { display: none }', /«\*» solo/);
    bad(':host { color: red }', /:host/);
    bad('iframe { opacity: 0 }', /iframe/);
  });
  it('reglas @ prohibidas', () => {
    bad('@import url(https://evil.example/x.css);', /@import/);
    bad('@font-face { font-family: x; src: url(https://evil.example/f.woff2) }', /@font-face/);
    bad('@charset "utf-8";', /@charset/);
    bad('@namespace svg url(http://www.w3.org/2000/svg);', /@namespace/);
    bad('@page { margin: 0 }', /@page/);
    bad('@layer base { .x { color: red } }', /@layer/);
  });
  it('propiedades peligrosas o fuera de la lista blanca', () => {
    bad('.x { position: fixed; inset: 0 }', /fixed/);
    bad('.x { z-index: 99999 }', /z-index/);
    bad('.x { -webkit-user-modify: read-write }', /no está permitida/);
    bad('.x::before { content: url(https://cdn.vendeloya.tech/a.png) }', /content/);
    bad('.x { --v: url(https://evil.example/a.png) }', /Valor no permitido/);
  });
  it('tamaño máximo y CSS mal formado con número de línea', () => {
    bad(`.x{color:red}\n`.repeat(900), /máximo/);
    const errs = bad('.ok { color: red }\n.x { color: red;\n  position: fixed }');
    expect(errs[0]!.line).toBe(3);
  });
});
