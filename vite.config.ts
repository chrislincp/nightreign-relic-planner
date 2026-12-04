import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.private/**'] } },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          portraits: ['./src/features/heroes/portraits.ts'],
          'nightlord-portraits': ['./src/features/reference/nightlord-portraits.ts'],
          'boss-portraits': ['./src/features/reference/non-nightlord-portraits.ts'],
        },
      },
    },
  },
  worker: { format: 'es' },
  test: { include: ['src/**/*.test.ts', 'tests/**/*.test.ts'] },
})
