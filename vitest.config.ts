import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    pool: 'forks',
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./tests/vitest.setup.ts'],
    env: {
      NODE_ENV: 'test',
    },
  },
  plugins: [
    {
      name: 'html-loader',
      transform(code, id) {
        if (id.endsWith('.html')) {
          return {
            code: `export default ${JSON.stringify(code)};`,
            map: null,
          };
        }
      },
    },
  ],
});
