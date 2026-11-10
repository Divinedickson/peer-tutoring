import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { cwd } from 'node:process'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, cwd(), 'DJANGO_')
  return {
    plugins: [react()],
    server: {
      proxy: {
        '/api': {
          target: env.DJANGO_API_TARGET || 'http://127.0.0.1:8000',
          // Preserve the frontend Host and Origin together so Django can check
          // same-origin CSRF requests. This is a development-only proxy.
          changeOrigin: false,
          proxyTimeout: 10000,
          configure(proxy) {
            proxy.on('error', (_error, _request, response) => {
              if (typeof response.writeHead === 'function' && !response.headersSent) {
                response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
                response.end(JSON.stringify({ detail: 'Account service unavailable.' }))
              }
            })
          },
        },
      },
    },
  }
})
