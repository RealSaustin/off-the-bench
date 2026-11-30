import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { include: ['src/**/*.test.ts', 'lines-worker/src/**/*.test.ts'], testTimeout: 60000 } })
