import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CATEGORY_IMAGE_MAX_BYTES,
  clampCrop,
  CROP_MAX_OUTPUT,
  CROP_MIN_OUTPUT,
  cropRect,
  initialCrop,
  outputSize,
  panBy,
  renderCrop,
  validateImageFile,
  zoomTo,
} from './crop';

const MB = 1024 * 1024;

describe('validación del archivo', () => {
  it('acepta JPG, PNG y WebP de hasta 5 MB', () => {
    expect(validateImageFile({ type: 'image/jpeg', size: 2 * MB })).toBeNull();
    expect(validateImageFile({ type: 'image/png', size: 5 * MB })).toBeNull();
    expect(validateImageFile({ type: 'image/webp', size: 10 })).toBeNull();
  });
  it('rechaza otros formatos y archivos pesados con mensajes claros', () => {
    expect(validateImageFile({ type: 'image/gif', size: 10 })).toMatch(/JPG, PNG o WebP/);
    expect(validateImageFile({ type: 'image/svg+xml', size: 10 })).toMatch(/Formato no permitido/);
    expect(validateImageFile({ type: 'image/jpeg', size: 6.2 * MB })).toBe('La imagen pesa 6.2 MB. El máximo es 5 MB.');
    expect(validateImageFile({ type: 'image/png', size: 0 })).toMatch(/vacío/);
  });
});

describe('encuadre cuadrado', () => {
  const V = 280;

  it('arranca centrado y cubriendo el visor', () => {
    const s = initialCrop(2000, 1000, V);
    expect(s.zoom).toBe(1);
    expect(s.y).toBe(0);
    expect(s.x).toBe((V - 560) / 2);
    expect(cropRect(s, 2000, 1000, V)).toEqual({ sx: 500, sy: 0, size: 1000 });
  });

  it('nunca deja bordes vacíos al arrastrar', () => {
    const s = panBy(initialCrop(2000, 1000, V), 10_000, -10_000, 2000, 1000, V);
    expect(s.x).toBe(0);
    expect(s.y).toBe(0);
    const r = cropRect(panBy(s, -10_000, 0, 2000, 1000, V), 2000, 1000, V);
    expect(r.sx + r.size).toBeCloseTo(2000);
  });

  it('el zoom reduce el área recortada y se mantiene entre 1× y 4×', () => {
    const s = zoomTo(initialCrop(1200, 1200, V), 2, 1200, 1200, V);
    const r = cropRect(s, 1200, 1200, V);
    expect(r.size).toBeCloseTo(600);
    expect(r.sx).toBeCloseTo(300); // zoom sobre el centro
    expect(clampCrop({ zoom: 9, x: 0, y: 0 }, 1200, 1200, V).zoom).toBe(4);
    expect(clampCrop({ zoom: 0.2, x: 0, y: 0 }, 1200, 1200, V).zoom).toBe(1);
  });

  it('la salida mide entre 800 y 1200 px de lado', () => {
    expect(outputSize(300)).toBe(CROP_MIN_OUTPUT);
    expect(outputSize(1000)).toBe(1000);
    expect(outputSize(4000)).toBe(CROP_MAX_OUTPUT);
  });
});

describe('exportación con canvas', () => {
  afterEach(() => vi.restoreAllMocks());

  /** Canvas simulado: `sizes` define el peso del blob en cada intento de calidad. */
  function mockCanvas(opts: { sizes?: number[]; webp?: boolean } = {}) {
    const ctx = { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: '', imageSmoothingEnabled: false, imageSmoothingQuality: 'low' };
    const calls: { type: string; quality: number }[] = [];
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: (cb: (b: Blob | null) => void, type: string, quality: number) => {
        calls.push({ type, quality });
        const outType = type === 'image/webp' && opts.webp === false ? 'image/png' : type;
        const size = opts.sizes?.[calls.filter((c) => c.type === outType).length - 1] ?? 300_000;
        cb({ size, type: outType } as Blob);
      },
    };
    const real = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? canvas : real(tag))) as typeof document.createElement);
    return { canvas, ctx, calls };
  }

  it('genera un cuadrado WebP ≥ 800 px desde el recorte', async () => {
    const { canvas, ctx } = mockCanvas();
    const blob = await renderCrop({} as CanvasImageSource, { sx: 100, sy: 0, size: 500 });
    expect(canvas.width).toBe(canvas.height);
    expect(canvas.width).toBeGreaterThanOrEqual(800);
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 100, 0, 500, 500, 0, 0, 800, 800);
    expect(blob.type).toBe('image/webp');
    expect(blob.size).toBeLessThanOrEqual(CATEGORY_IMAGE_MAX_BYTES);
  });

  it('baja la calidad hasta quedar por debajo de 5 MB', async () => {
    const { calls } = mockCanvas({ sizes: [7 * MB, 6 * MB, 4 * MB] });
    const blob = await renderCrop({} as CanvasImageSource, { sx: 0, sy: 0, size: 3000 });
    expect(blob.size).toBe(4 * MB);
    expect(calls.map((c) => c.quality)).toEqual([0.9, 0.8, 0.7]);
  });

  it('usa JPEG si el navegador no soporta WebP', async () => {
    const { canvas } = mockCanvas({ webp: false });
    const blob = await renderCrop({} as CanvasImageSource, { sx: 0, sy: 0, size: 1100 });
    expect(blob.type).toBe('image/jpeg');
    expect(canvas.width).toBe(1100);
  });

  it('falla con un mensaje claro si nunca baja de 5 MB', async () => {
    mockCanvas({ sizes: [9 * MB, 9 * MB, 9 * MB, 9 * MB, 9 * MB] });
    await expect(renderCrop({} as CanvasImageSource, { sx: 0, sy: 0, size: 1000 })).rejects.toThrow(/más de 5 MB/);
  });
});
