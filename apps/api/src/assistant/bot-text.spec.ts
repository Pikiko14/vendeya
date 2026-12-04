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
