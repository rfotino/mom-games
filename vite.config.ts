import { defineConfig } from 'vitest/config';
export default defineConfig({
  base: './',
  server: {
    proxy: {
      '/api/': {
        target: 'http://127.0.0.1:' + (process.env.PARLOR_ROOM_PORT || '4389'),
        rewrite: path => path.slice('/api'.length),
      },
    },
  },
  build: {
    manifest: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'word-lexicon', test: 'lexicon.json' }],
        },
      },
    },
  },
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.spec.ts'],
    exclude: ['tests/e2e/**'],
  },
});
