import { IntentClassifierService } from './intent-classifier.service';

describe('clasificador de intenciones (NLP.js)', () => {
  const c = new IntentClassifierService();
  beforeAll(() => c.ready(), 30_000);

  it.each([
    ['oiga y ustedes a qué horas es que abren', 'HOURS'],
    ['parce cuánto me sale eso', 'PRICE'],
    ['qué tienen pa comer', 'CATALOG'],
    ['puedo pagarte por nequi', 'PAYMENT'],
    ['mándame la foto', 'PHOTO'],
    ['cuál es su dirección exacta', 'LOCATION'],
  ])('"%s" → %s', async (text, intent) => {
    expect((await c.classify(text))?.intent).toBe(intent);
  });

  it('no inventa intención para texto sin sentido', async () => {
    expect(await c.classify('xyzzy plumbus')).toBeNull();
    expect(await c.classify('asdf qwerty')).toBeNull();
  });
});
