import { renderEmailHtml, renderEmailText } from './email-template';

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
