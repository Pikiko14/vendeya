import { describe, expect, it } from 'vitest';
import { contactEmail, cop, displayPrice, highlightedPlan, panelOrigin, planFeatures, planLimits, sanitizePlans, yearlySavingsMonths, type PublicPlan } from '../utils/landing';

const plan = (over: Partial<PublicPlan> = {}): PublicPlan => ({
  code: 'PRO',
  name: 'Pro',
  priceMonthly: 89_900,
  priceYearly: 899_000,
  maxLocations: 3,
  maxSkus: 3000,
  maxUsers: 5,
  maxPriceLists: 3,
  maxWhatsappNumbers: 1,
  campaignRecipientsMonthly: 2000,
  aiCreditsMonthly: 0,
  features: ['bot', 'whatsappCloud', 'pos', 'accounting', 'eInvoicing'],
  ...over,
});

describe('página promocional: planes', () => {
  it('formatea pesos colombianos sin decimales', () => {
    expect(cop(89_900)).toBe('$89.900');
    expect(cop(0)).toBe('$0');
  });

  it('calcula los meses que se ahorran pagando el año', () => {
    expect(yearlySavingsMonths(plan())).toBe(2);
    expect(yearlySavingsMonths(plan({ priceYearly: 89_900 * 12 }))).toBe(0);
    expect(yearlySavingsMonths(plan({ priceMonthly: 0, priceYearly: 0 }))).toBe(0);
  });

  it('muestra el precio mensual o el anual dividido en 12', () => {
    expect(displayPrice(plan(), 'monthly')).toEqual({ main: 89_900, note: 'al mes' });
    const y = displayPrice(plan(), 'yearly');
    expect(y.main).toBe(Math.round(899_000 / 12));
    expect(y.note).toContain('$899.000 al año');
    expect(displayPrice(plan({ priceMonthly: 0, priceYearly: 0 }), 'yearly')).toEqual({ main: 0, note: 'Para siempre' });
  });

  it('describe límites y funciones en lenguaje sencillo, sin códigos internos', () => {
    expect(planLimits(plan({ maxSkus: null }))).toContain('Productos ilimitados');
    expect(planLimits(plan({ maxLocations: 1, maxUsers: 1 }))).toEqual(expect.arrayContaining(['1 sede', '1 usuario']));
    const f = planFeatures(plan({ features: ['whatsappBaileys', 'whatsappCloud', 'pos', 'watermark', 'algoNuevo'] }));
    expect(f[0]).toMatch(/Punto de venta/);
    expect(f.join(' ')).not.toMatch(/código QR/); // con la oficial no se repite la de QR
    expect(f.join(' ')).not.toMatch(/watermark|algoNuevo/);
  });

  it('resalta el primer plan con punto de venta', () => {
    expect(highlightedPlan([plan({ code: 'FREE', features: [] }), plan({ code: 'PRO' }), plan({ code: 'DISTRIBUTOR' })])).toBe('PRO');
    expect(highlightedPlan([plan({ features: [] })])).toBeNull();
  });

  it('valida la respuesta del API', () => {
    expect(sanitizePlans(null)).toEqual([]);
    expect(sanitizePlans([{ code: 1 }, 'x'])).toEqual([]);
    const [p] = sanitizePlans([{ code: 'FREE', name: 'Gratis', priceMonthly: -5, maxSkus: 50, features: ['watermark', 3] }]);
    expect(p).toMatchObject({ code: 'FREE', priceMonthly: 0, maxSkus: 50, maxLocations: 1, features: ['watermark'] });
  });
});

describe('página promocional: enlaces', () => {
  it('usa el primer origen del panel para registro e ingreso', () => {
    expect(panelOrigin('https://app.vendeloya.tech,https://otro.tech', 'https://vendeloya.tech')).toBe('https://app.vendeloya.tech');
    expect(panelOrigin('', 'http://localhost:8088')).toBe('http://localhost:8088');
    expect(panelOrigin('javascript:alert(1)', 'https://vendeloya.tech/')).toBe('https://vendeloya.tech');
  });

  it('arma el correo de ventas con el dominio de la marca', () => {
    expect(contactEmail('https://www.vendeloya.tech')).toBe('ventas@vendeloya.tech');
    expect(contactEmail('http://localhost:8088')).toBe('ventas@vendeya.co');
  });
});
