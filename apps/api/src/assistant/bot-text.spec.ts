import { isPhotoRequest, parseQuantity } from './assistant.service';

describe('textos del bot', () => {
  it('reconoce pedidos de foto', () => {
    for (const t of ['muéstrame 1 foto de la diadema', 'foto?', 'tienes fotos', 'mandame una imagen', '¿cómo se ve?']) expect(isPhotoRequest(t)).toBe(true);
    for (const t of ['2', 'quiero 3', '¿cómo es el pago?', 'hola', 'a domicilio']) expect(isPhotoRequest(t)).toBe(false);
  });
  it('toma la cantidad solo cuando el mensaje es una cantidad', () => {
    expect(parseQuantity('2')).toBe(2);
    expect(parseQuantity('quiero 3')).toBe(3);
    expect(parseQuantity('5 unidades')).toBe(5);
    expect(parseQuantity('dos')).toBe(2);
    expect(parseQuantity('muéstrame 1 foto de la diadema')).toBeNaN();
    expect(parseQuantity('la de 20 mil')).toBeNaN();
  });
});

import { detectIntent, namesProduct } from './nlu';

describe('charla y productos (prueba real del comercio)', () => {
  it('"que tal??" y "cómo estás" son saludo, no catálogo', () => {
    for (const t of ['que tal??', 'qué tal', 'como estas?', 'y tú cómo vas', 'todo bien?', 'bien y tu??']) expect(detectIntent(t)).toBe('GREETING');
  });

  it('una palabra parecida no es nombrar el producto ("usas" ≠ "USB")', () => {
    const mouse = 'Mouse Alámbrico USB Óptico Genius Mouse Color Blanco Negro';
    expect(namesProduct('usas pln??', mouse)).toBe(false);
    expect(namesProduct('usas plan', mouse)).toBe(false);
    expect(namesProduct('quiero un mouse', mouse)).toBe(true);
    expect(namesProduct('mouse usb', mouse)).toBe(true);
  });

  it('tolera errores de tipeo y plurales reales', () => {
    expect(namesProduct('camisata negra', 'Camiseta básica Negro')).toBe(true);
    expect(namesProduct('audifonos', 'Audífonos Sony WH-1000XM5')).toBe(true);
    expect(namesProduct('diademas', 'Diadema Gamer HyperX Cloud')).toBe(true);
    expect(namesProduct('teclad', 'Teclado Mecánico Redragon')).toBe(true);
  });
});

describe('carrito vs pedido', () => {
  it('"agrega al carrito la diadema" es un pedido; "ver mi carrito" es el carrito', () => {
    expect(detectIntent('agrega al carrito la diadema gamer')).toBe('ORDER');
    expect(detectIntent('agregar al carrito el teclado')).toBe('ORDER');
    expect(detectIntent('ver mi carrito')).toBe('CART');
    expect(detectIntent('la quiero comprar')).toBe('ORDER');
  });
});
