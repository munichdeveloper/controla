import { fileURLToPath } from 'url';
import { defineConfig } from 'vitest/config';
import { transformWithOxc } from 'vite';

export default defineConfig({
  plugins: [
    {
      // Next.js pages are .js files containing JSX; compile them as JSX for tests.
      name: 'jsx-in-js',
      enforce: 'pre',
      transform(code, id) {
        if (!/\/src\/.*\.js$/.test(id)) return null;
        return transformWithOxc(code, id, { lang: 'jsx', jsx: { runtime: 'automatic' } });
      },
    },
  ],
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    setupFiles: ['./vitest.setup.ts'],
  },
});
