/**
 * Recorte cuadrado de imágenes en el navegador (sin dependencias): el usuario encuadra la imagen
 * en un visor cuadrado (arrastrar + zoom) y la exportamos con un canvas a un cuadrado ≥ 800 px.
 */

export const CATEGORY_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const CATEGORY_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** Lado mínimo de la imagen recortada que se sube. */
export const CROP_MIN_OUTPUT = 800;
/** Lado máximo: no inventamos píxeles de más ni subimos archivos innecesariamente pesados. */
export const CROP_MAX_OUTPUT = 1200;
export const CROP_MAX_ZOOM = 4;

/** Mensaje de error si el archivo no sirve (tipo o peso), o null si está bien. */
export function validateImageFile(file: { type: string; size: number }): string | null {
  if (!(CATEGORY_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Formato no permitido. Usa una imagen JPG, PNG o WebP.';
  if (file.size > CATEGORY_IMAGE_MAX_BYTES) return `La imagen pesa ${(file.size / 1024 / 1024).toFixed(1)} MB. El máximo es 5 MB.`;
  if (file.size === 0) return 'El archivo está vacío.';
  return null;
}

/** Estado del encuadre: zoom (1 = la imagen cubre justo el visor) y posición de la esquina superior izquierda en px del visor. */
export interface CropState {
  zoom: number;
  x: number;
  y: number;
}

/** Escala (px del visor por px de la imagen) con la que la imagen cubre el visor cuadrado. */
export function coverScale(width: number, height: number, viewport: number): number {
  return viewport / Math.min(width, height);
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Ajusta zoom y posición para que la imagen siempre cubra todo el visor (sin bordes vacíos). */
export function clampCrop(s: CropState, width: number, height: number, viewport: number): CropState {
  const zoom = clamp(s.zoom, 1, CROP_MAX_ZOOM);
  const scale = coverScale(width, height, viewport) * zoom;
  const w = width * scale;
  const h = height * scale;
  return { zoom, x: clamp(s.x, viewport - w, 0), y: clamp(s.y, viewport - h, 0) };
}

/** Encuadre inicial: imagen centrada cubriendo el visor. */
export function initialCrop(width: number, height: number, viewport: number): CropState {
  const scale = coverScale(width, height, viewport);
  return { zoom: 1, x: (viewport - width * scale) / 2, y: (viewport - height * scale) / 2 };
}

/** Cambia el zoom manteniendo fijo el punto del visor `(cx, cy)` (por defecto, el centro). */
export function zoomTo(s: CropState, zoom: number, width: number, height: number, viewport: number, cx = viewport / 2, cy = viewport / 2): CropState {
  const z = clamp(zoom, 1, CROP_MAX_ZOOM);
  const k = z / s.zoom;
  return clampCrop({ zoom: z, x: cx - (cx - s.x) * k, y: cy - (cy - s.y) * k }, width, height, viewport);
}

/** Desplaza el encuadre (arrastre o flechas del teclado). */
export function panBy(s: CropState, dx: number, dy: number, width: number, height: number, viewport: number): CropState {
  return clampCrop({ ...s, x: s.x + dx, y: s.y + dy }, width, height, viewport);
}

/** Cuadrado de la imagen original (en px de la imagen) que se ve en el visor. */
export function cropRect(s: CropState, width: number, height: number, viewport: number): { sx: number; sy: number; size: number } {
  const c = clampCrop(s, width, height, viewport);
  const scale = coverScale(width, height, viewport) * c.zoom;
  // Píxeles enteros: evita bordes borrosos por medio píxel y errores de redondeo.
  const size = Math.round(Math.min(viewport / scale, width, height));
  return { sx: Math.round(clamp(-c.x / scale, 0, width - size)), sy: Math.round(clamp(-c.y / scale, 0, height - size)), size };
}

/** Lado de la imagen exportada: el recorte original, entre 800 y 1200 px. */
export function outputSize(cropSize: number): number {
  return Math.round(clamp(cropSize, CROP_MIN_OUTPUT, CROP_MAX_OUTPUT));
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
}

/**
 * Dibuja el recorte en un canvas cuadrado y lo exporta en WebP (o JPEG si el navegador no soporta
 * WebP), bajando la calidad hasta quedar por debajo de 5 MB.
 */
export async function renderCrop(source: CanvasImageSource, rect: { sx: number; sy: number; size: number }): Promise<Blob> {
  const side = outputSize(rect.size);
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Tu navegador no permite recortar imágenes.');
  // Fondo blanco: los PNG con transparencia no quedan negros si terminan en JPEG.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, side, side);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, rect.sx, rect.sy, rect.size, rect.size, 0, 0, side, side);
  let type = 'image/webp';
  for (const quality of [0.9, 0.8, 0.7, 0.55, 0.4]) {
    let blob = await toBlob(canvas, type, quality);
    if (blob && blob.type !== type) {
      // Sin soporte de WebP el navegador devuelve PNG: usamos JPEG.
      type = 'image/jpeg';
      blob = await toBlob(canvas, type, quality);
    }
    if (!blob) throw new Error('No pudimos procesar la imagen.');
    if (blob.size <= CATEGORY_IMAGE_MAX_BYTES) return blob;
  }
  throw new Error('La imagen recortada sigue pesando más de 5 MB. Prueba con otra imagen.');
}

/** Carga un archivo como imagen decodificada (para el visor y el canvas). */
export function loadImage(file: Blob): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No pudimos leer la imagen. Puede estar dañada.'));
    };
    img.src = url;
  });
}
