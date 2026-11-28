import { ORDER_TRANSITIONS } from '@vendeya/shared';
import { describe, expect, it } from 'vitest';
import { statusVariant } from './orders/api';
import { attrsKey, flattenCategories, variantMatrix, type Category } from './products/api';
import { templateVarCount } from './whatsapp/api';

describe('productos', () => {
  it('genera la matriz de variantes Talla × Color', () => {
    const m = variantMatrix([
      { name: 'Talla', values: ['S', 'M'] },
      { name: 'Color', values: ['Rojo', 'Azul', 'Negro'] },
    ]);
    expect(m).toHaveLength(6);
    expect(m[0]).toEqual({ Talla: 'S', Color: 'Rojo' });
    expect(variantMatrix([])).toEqual([{}]);
    expect(variantMatrix([{ name: ' ', values: ['x'] }])).toEqual([{}]);
  });

  it('la clave de atributos no depende del orden', () => {
    expect(attrsKey({ Talla: 'M', Color: 'Rojo' })).toBe(attrsKey({ Color: 'Rojo', Talla: 'M' }));
  });

  it('aplana el árbol de categorías con sangría', () => {
    const tree: Category[] = [
      { id: 'a', name: 'Ropa', slug: 'ropa', parentId: null, sortOrder: 0, _count: { products: 0 }, children: [{ id: 'b', name: 'Camisetas', slug: 'c', parentId: 'a', sortOrder: 0, _count: { products: 0 }, children: [] }] },
    ];
    expect(flattenCategories(tree).map((c) => c.label)).toEqual(['Ropa', '— Camisetas']);
  });
});

describe('pedidos y WhatsApp', () => {
  it('colorea estados finales y pendientes', () => {
    expect(statusVariant('DELIVERED')).toBe('success');
    expect(statusVariant('CANCELLED')).toBe('danger');
    expect(statusVariant('PENDING')).toBe('warning');
    expect(ORDER_TRANSITIONS.PENDING).toContain('CONFIRMED');
  });

  it('cuenta las variables {{n}} de una plantilla', () => {
    expect(templateVarCount('Hola {{1}}, tu pedido #{{2}} está listo')).toBe(2);
    expect(templateVarCount('Sin variables')).toBe(0);
  });
});
