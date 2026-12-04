import { defineConfig } from 'vite'

// Excel data is loaded as an optional runtime file. Only the sample enters dist.
export default defineConfig({
  optimizeDeps: { include: ['jszip'] },
  build: { target: 'esnext' },
  server: { host: '127.0.0.1' },
})
