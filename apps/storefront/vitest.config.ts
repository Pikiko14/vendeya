import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileScript, parse } from 'vue/compiler-sfc';
import { defineConfig, type Plugin } from 'vitest/config';

/**
 * Compilador mínimo de SFC para las pruebas (sin @vitejs/plugin-vue): `X.vue` se resuelve como
 * `X.vue.ts` para que vite le quite los tipos con esbuild. Solo para componentes con
 * importaciones explícitas (los auto-imports de Nuxt no existen aquí).
 */
function vueSfcLite(): Plugin {
  const SUFFIX = '.vue.ts';
  return {
    name: 'vy-vue-sfc-lite',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!source.endsWith('.vue')) return null;
      const r = await this.resolve(source, importer, { skipSelf: true });
      return r ? `${r.id}${SUFFIX.slice(4)}` : null;
    },
    load(id) {
      if (!id.endsWith(SUFFIX)) return null;
      const file = id.slice(0, -3);
      const { descriptor } = parse(readFileSync(file, 'utf8'), { filename: file });
      return compileScript(descriptor, { id: file, inlineTemplate: true }).content;
    },
  };
}

export default defineConfig({
  plugins: [vueSfcLite()],
  resolve: {
    alias: {
      '@vendeya/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
      '~': fileURLToPath(new URL('./', import.meta.url)),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
