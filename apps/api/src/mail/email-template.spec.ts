import { BRAND_LOGO_CID, brandColor, renderEmailHtml, renderEmailText } from './email-template';

describe('plantilla de correo', () => {
  const base = { title: 'Hola <b>', paragraphs: ['Texto & "comillas"'], action: { url: 'https://app.vendeloya.tech/x?token=abc', label: 'Ir' } };

  it('escapa todo el contenido', () => {
    const html = renderEmailHtml({ ...base, details: [{ label: '<i>', value: "<script>alert('x')</script>" }], sender: 'Tienda <X>' });
    expect(html).not.toMatch(/<script>|<b>|<i>|<X>/);
    expect(html).toContain('Hola &lt;b&gt;');
    expect(html).toContain('&lt;script&gt;');
  });

  it('solo acepta enlaces http(s)', () => {
    const html = renderEmailHtml({ ...base, action: { url: 'javascript:alert(1)', label: 'Ir' } });
    expect(html).not.toContain('javascript:');
    expect(renderEmailText({ ...base, action: { url: 'javascript:alert(1)', label: 'Ir' } })).not.toContain('javascript:');
  });

  it('el texto plano incluye el enlace, los datos y quién envía', () => {
    const text = renderEmailText({ ...base, details: [{ label: 'Valor', value: '$ 10.000' }], sender: 'Tienda Sol' });
    expect(text).toContain('token=abc');
    expect(text).toContain('Valor: $ 10.000');
    expect(text).toContain('Enviado por Tienda Sol');
  });
});

describe('marca del comercio', () => {
  it('muestra logo en línea, nombre, datos y enlace a la tienda; escapa todo', () => {
    const html = renderEmailHtml({ title: 'Factura', paragraphs: ['x'], brand: { name: 'Don <Pepe>', logo: Buffer.from('png'), color: '#16a34a', lines: ['NIT 900123456-7', 'Bogotá'], link: { url: 'https://donpepe.vendeloya.tech', label: 'Visita nuestra tienda' } } });
    expect(html).toContain(`cid:${BRAND_LOGO_CID}`);
    expect(html).toContain('Don &lt;Pepe&gt;');
    expect(html).toContain('NIT 900123456-7 · Bogotá');
    expect(html).toContain('https://donpepe.vendeloya.tech');
    expect(html).not.toContain('>VendeYa</td>');
  });
  it('sin logo usa la inicial; el color claro se oscurece para que el texto blanco se lea', () => {
    expect(renderEmailHtml({ title: 't', paragraphs: [], brand: { name: 'sol' } })).toContain('>S</td>');
    expect(brandColor('#ffff00')).not.toBe('#ffff00');
    expect(brandColor('#4f46e5')).toBe('#4f46e5');
    expect(brandColor('red')).toBe('#4f46e5');
  });
});
