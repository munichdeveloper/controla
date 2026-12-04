import { fileURLToPath } from 'url';
import { transformWithOxc } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [{
    name: 'next-jsx-in-js',
    enforce: 'pre',
    transform(code, id) {
      // Next.js accepts JSX in .js pages and components; Vite needs it transformed
      // before import analysis when integration tests import those modules.
      if (!id.includes('/src/') || !id.endsWith('.js')) return;
      return transformWithOxc(code, id, { lang: 'jsx', jsx: { runtime: 'automatic' } });
    },
  }],
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
