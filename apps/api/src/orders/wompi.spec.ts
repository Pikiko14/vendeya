import { createHash } from 'node:crypto';
import { buildCheckoutUrl, integritySignature, isSandboxKey, verifyWompiEvent, wompiApiBase } from './wompi';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

describe('Wompi', () => {
  it('firma de integridad = SHA256(referencia + centavos + moneda + secreto)', () => {
    expect(integritySignature('VYSUB-abc-123', 8990000, 'COP', 'test_integrity_X')).toBe(sha('VYSUB-abc-1238990000COPtest_integrity_X'));
    expect(integritySignature('VYSUB-abc-123', 8990000, 'COP', 'test_integrity_X')).toMatch(/^[a-f0-9]{64}$/);
  });

  it('arma el Web Checkout con monto en centavos, firma y redirección', () => {
    const url = new URL(
      buildCheckoutUrl({ publicKey: 'pub_test_abc', integritySecret: 'test_integrity_X', reference: 'VYSUB-r1', amountCOP: 89900, redirectUrl: 'https://app.vendeloya.tech/plan/resultado' }),
    );
    expect(url.origin + url.pathname).toBe('https://checkout.wompi.co/p/');
    expect(url.searchParams.get('public-key')).toBe('pub_test_abc');
    expect(url.searchParams.get('amount-in-cents')).toBe('8990000');
    expect(url.searchParams.get('currency')).toBe('COP');
    expect(url.searchParams.get('reference')).toBe('VYSUB-r1');
    expect(url.searchParams.get('signature:integrity')).toBe(sha('VYSUB-r18990000COPtest_integrity_X'));
    expect(url.searchParams.get('redirect-url')).toBe('https://app.vendeloya.tech/plan/resultado');
  });

  it('no arma el checkout sin llave pública o secreto de integridad', () => {
    expect(() => buildCheckoutUrl({ publicKey: '', integritySecret: 'x', reference: 'r', amountCOP: 1, redirectUrl: 'https://x' })).toThrow();
    expect(() => buildCheckoutUrl({ publicKey: 'pub_test_a', integritySecret: '', reference: 'r', amountCOP: 1, redirectUrl: 'https://x' })).toThrow();
  });

  it('distingue llaves de pruebas y de producción', () => {
    expect(isSandboxKey('pub_test_abc')).toBe(true);
    expect(isSandboxKey('pub_prod_abc')).toBe(false);
    expect(wompiApiBase('pub_test_abc')).toBe('https://sandbox.wompi.co/v1');
    expect(wompiApiBase('pub_prod_abc')).toBe('https://production.wompi.co/v1');
  });

  describe('eventos', () => {
    const secret = 'test_events_S3cr3t';
    const make = (overrides: Partial<{ amount: number; status: string; checksum: string }> = {}) => {
      const transaction = { id: '1234-1610641025-49201', reference: 'VYSUB-r1', status: overrides.status ?? 'APPROVED', amount_in_cents: overrides.amount ?? 8990000 };
      const timestamp = 1730000000;
      const properties = ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'];
      const checksum = overrides.checksum ?? sha(`${transaction.id}${transaction.status}${transaction.amount_in_cents}${timestamp}${secret}`);
      return Buffer.from(JSON.stringify({ event: 'transaction.updated', data: { transaction }, signature: { properties, checksum }, timestamp }));
    };

    it('acepta un evento con checksum correcto y devuelve la transacción', () => {
      const r = verifyWompiEvent(make(), secret);
      expect(r).toEqual({ valid: true, transaction: { id: '1234-1610641025-49201', reference: 'VYSUB-r1', status: 'APPROVED', amountCOP: 89900 } });
    });

    it('rechaza un evento con el monto alterado', () => {
      const original = JSON.parse(make().toString());
      original.data.transaction.amount_in_cents = 100;
      expect(verifyWompiEvent(Buffer.from(JSON.stringify(original)), secret).valid).toBe(false);
    });

    it('rechaza checksum incorrecto, secreto vacío y JSON inválido', () => {
      expect(verifyWompiEvent(make({ checksum: 'a'.repeat(64) }), secret).valid).toBe(false);
      expect(verifyWompiEvent(make(), '').valid).toBe(false);
      expect(verifyWompiEvent(Buffer.from('{no json'), secret).valid).toBe(false);
      expect(verifyWompiEvent(make(), 'otro_secreto').valid).toBe(false);
    });
  });
});
