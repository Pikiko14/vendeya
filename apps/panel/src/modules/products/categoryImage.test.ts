import type { Role } from '@vendeya/shared';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { ApiError } from '@/lib/errors';

const post = vi.fn();
const del = vi.fn();
const get = vi.fn();
vi.mock('@/lib/api', () => ({
  api: { post: (...a: unknown[]) => post(...a) },
  http: { get: (...a: unknown[]) => get(...a), post: vi.fn(), patch: vi.fn(), delete: (...a: unknown[]) => del(...a) },
}));

let role: Role = 'OWNER';
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ hasRole: (...roles: Role[]) => roles.includes(role) }) }));

const renderCrop = vi.fn();
vi.mock('./crop', async (orig) => ({
  ...(await orig<typeof import('./crop')>()),
  loadImage: vi.fn(async () => ({ img: { naturalWidth: 1600, naturalHeight: 1200 } as HTMLImageElement, url: 'blob:preview' })),
  renderCrop: (...a: unknown[]) => renderCrop(...a),
}));

import { CATEGORY_EDITOR_ROLES, categoriesApi, type Category } from './api';
import CategoriesPage from './CategoriesPage.vue';
import CategoryImageDialog from './CategoryImageDialog.vue';
import CategoryThumb from './CategoryThumb.vue';

const cat = (over: Partial<Category> = {}): Category => ({ id: 'c1', name: 'Ropa de playa', slug: 'ropa-de-playa', parentId: null, sortOrder: 0, _count: { products: 3 }, children: [], ...over });
const global = { stubs: { teleport: true, RouterLink: true } };

beforeEach(() => {
  setActivePinia(createPinia());
  post.mockReset();
  del.mockReset();
  get.mockReset();
  renderCrop.mockReset();
  URL.revokeObjectURL = vi.fn();
  role = 'OWNER';
});

function pickFile(w: ReturnType<typeof mount>, file: File) {
  const input = w.find('[data-testid="cat-image-input"]');
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
  return input.trigger('change');
}

describe('API de imagen de categoría', () => {
  it('sube como multipart `file` al endpoint de la categoría e informa el progreso', async () => {
    post.mockImplementation(async (_url: string, _fd: FormData, cfg: { onUploadProgress: (e: { loaded: number; total: number }) => void }) => {
      cfg.onUploadProgress({ loaded: 50, total: 100 });
      return { data: { imageUrl: 'u', imageThumbUrl: 't', imageBlur: 'b' } };
    });
    const progress: number[] = [];
    const r = await categoriesApi.uploadImage('c1', new Blob(['x'], { type: 'image/webp' }), (p) => progress.push(p));
    expect(post.mock.calls[0]![0]).toBe('/categories/c1/image');
    const fd = post.mock.calls[0]![1] as FormData;
    expect((fd.get('file') as File).name).toBe('categoria.webp');
    expect(progress).toEqual([50]);
    expect(r.imageThumbUrl).toBe('t');
  });

  it('quita la imagen con DELETE', async () => {
    del.mockResolvedValue(undefined);
    await categoriesApi.removeImage('c9');
    expect(del).toHaveBeenCalledWith('/categories/c9/image');
  });
});

describe('diálogo de imagen', () => {
  it('valida tipo y peso antes de recortar', async () => {
    const w = mount(CategoryImageDialog, { props: { open: true, category: cat() }, global });
    await pickFile(w, new File(['x'], 'a.gif', { type: 'image/gif' }));
    await flushPromises();
    expect(w.text()).toContain('Formato no permitido');
    const big = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    Object.defineProperty(big, 'size', { value: 6 * 1024 * 1024 });
    await pickFile(w, big);
    await flushPromises();
    expect(w.text()).toContain('El máximo es 5 MB');
    expect(w.find('[data-testid="crop-viewport"]').exists()).toBe(false);
  });

  it('recorta y sube; emite la imagen nueva', async () => {
    renderCrop.mockResolvedValue(new Blob(['y'], { type: 'image/webp' }));
    post.mockResolvedValue({ data: { imageUrl: 'u', imageThumbUrl: 't', imageBlur: 'b' } });
    const w = mount(CategoryImageDialog, { props: { open: true, category: cat() }, global });
    await pickFile(w, new File(['x'], 'foto.png', { type: 'image/png' }));
    await flushPromises();
    expect(w.find('[data-testid="crop-viewport"]').exists()).toBe(true);
    await w.findAll('button').find((b) => b.text().includes('Guardar imagen'))!.trigger('click');
    await flushPromises();
    // Recorte cuadrado de una imagen 1600×1200: lado 1200 centrado.
    expect(renderCrop.mock.calls[0]![1]).toEqual({ sx: 200, sy: 0, size: 1200 });
    expect(post.mock.calls[0]![0]).toBe('/categories/c1/image');
    expect(w.emitted('saved')![0]).toEqual([{ imageUrl: 'u', imageThumbUrl: 't', imageBlur: 'b' }]);
    expect(w.emitted('update:open')!.at(-1)).toEqual([false]);
  });

  it('muestra el error del API y deja reintentar', async () => {
    renderCrop.mockResolvedValue(new Blob(['y'], { type: 'image/webp' }));
    post.mockRejectedValue(new ApiError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'La imagen no es válida' }));
    const w = mount(CategoryImageDialog, { props: { open: true, category: cat() }, global });
    await pickFile(w, new File(['x'], 'foto.jpg', { type: 'image/jpeg' }));
    await flushPromises();
    await w.findAll('button').find((b) => b.text().includes('Guardar imagen'))!.trigger('click');
    await flushPromises();
    expect(w.text()).toContain('La imagen no es válida');
    expect(w.emitted('saved')).toBeUndefined();
    expect(w.find('[data-testid="crop-viewport"]').exists()).toBe(true);
  });

  it('quita la imagen actual', async () => {
    del.mockResolvedValue(undefined);
    const w = mount(CategoryImageDialog, { props: { open: true, category: cat({ imageThumbUrl: 'https://t', imageUrl: 'https://u' }) }, global });
    expect(w.find('img').attributes('src')).toBe('https://t');
    await w.findAll('button').find((b) => b.text().includes('Quitar imagen'))!.trigger('click');
    await flushPromises();
    expect(del).toHaveBeenCalledWith('/categories/c1/image');
    expect(w.emitted('removed')).toHaveLength(1);
  });
});

describe('permisos', () => {
  it('los roles que editan categorías son los mismos del API', () => {
    expect([...CATEGORY_EDITOR_ROLES]).toEqual(['OWNER', 'ADMIN', 'WAREHOUSE']);
  });

  it('la miniatura solo es un botón para quien puede editar', async () => {
    const ro = mount(CategoryThumb, { props: { category: cat(), canEdit: false } });
    expect(ro.find('button').exists()).toBe(false);
    expect(ro.text()).toContain('RD');
    const ed = mount(CategoryThumb, { props: { category: cat({ imageThumbUrl: 'https://t' }), canEdit: true } });
    expect(ed.find('button').attributes('aria-label')).toBe('Cambiar la imagen de Ropa de playa');
    await ed.find('button').trigger('click');
    expect(ed.emitted('edit')).toHaveLength(1);
  });

  it.each<[Role, boolean]>([
    ['OWNER', true],
    ['WAREHOUSE', true],
    ['SELLER', false],
    ['READONLY', false],
  ])('Categorías: %s ve los controles de imagen → %s', async (r, visible) => {
    role = r;
    get.mockResolvedValue([cat({ imageThumbUrl: 'https://t' })]);
    const w = mount(CategoriesPage, { global });
    await flushPromises();
    await nextTick();
    expect(w.find('[aria-label="Imagen de Ropa de playa"]').exists()).toBe(visible);
    expect(w.find('[data-testid="category-thumb"] img').attributes('src')).toBe('https://t');
  });
});
