import { describe, expect, it } from 'vitest';
import { fromPriceList, resolvePrice } from './pricing';

const arroz = { id: 'v-arroz', price: 3200, salePrice: null };
const paca = { factor: 25, price: 75000 };
const pacaSinPrecio = { factor: 25, price: null };
const mayorista = { prices: { 'v-arroz': 2900 } };

describe('precio referencial desde la lista de precios', () => {
  it('precio base sin lista ni oferta', () => {
    expect(resolvePrice(arroz)).toBe(3200);
  });

  it('usa el precio de la lista del cliente cuando existe para la variante', () => {
    expect(resolvePrice(arroz, null, mayorista)).toBe(2900);
    expect(fromPriceList('v-arroz', mayorista)).toBe(true);
  });

  it('si la lista no tiene la variante usa oferta o base', () => {
    expect(resolvePrice({ id: 'otro', price: 5000, salePrice: 4500 }, null, mayorista)).toBe(4500);
    expect(resolvePrice({ id: 'otro', price: 5000, salePrice: 6000 }, null, mayorista)).toBe(5000);
    expect(fromPriceList('otro', mayorista)).toBe(false);
  });

  it('la lista tiene prioridad sobre la oferta', () => {
    expect(resolvePrice({ ...arroz, salePrice: 3000 }, null, mayorista)).toBe(2900);
  });

  it('unidad de venta: precio propio de la unidad o unitario × factor', () => {
    expect(resolvePrice(arroz, paca, mayorista)).toBe(75000);
    expect(resolvePrice(arroz, pacaSinPrecio, mayorista)).toBe(2900 * 25);
    expect(resolvePrice(arroz, pacaSinPrecio, null)).toBe(3200 * 25);
  });
});
