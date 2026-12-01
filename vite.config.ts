import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

const localTextFile = new URL('./.private/effect-labels-1.03.5.zh-CN.json', import.meta.url)

function readLocalEffectLabels(): Record<string, string> {
  if (!existsSync(localTextFile)) return {}
  const labels: unknown = JSON.parse(readFileSync(localTextFile, 'utf8'))
  if (
    !labels ||
    typeof labels !== 'object' ||
    Array.isArray(labels) ||
    !Object.entries(labels).every(
      ([id, text]) => /^\d+$/.test(id) && typeof text === 'string' && text.trim().length > 0,
    )
  ) {
    throw new Error('Invalid local effect text configuration for Regulation 1.03.5')
  }
  return labels as Record<string, string>
}

export default defineConfig(({ command, mode }) => ({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  define: {
    __LOCAL_EFFECT_LABELS__: JSON.stringify(
      command === 'serve' && mode === 'development' ? readLocalEffectLabels() : {},
    ),
  },
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.private/**'] } },
  worker: { format: 'es' },
  test: { include: ['src/**/*.test.ts', 'tests/**/*.test.ts'] },
}))
