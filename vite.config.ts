import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { copyFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const remindersLanding = fileURLToPath(new URL('./public/reminders/index.html', import.meta.url))
const reminderSamples = fileURLToPath(new URL('./public/reminders/samples/index.html', import.meta.url))
const reminderSampleCards = fileURLToPath(new URL('./public/reminders/samples/cards/index.html', import.meta.url))

const serveRemindersLanding = (req, res, next) => {
  const path = String(req.url || '').split('?')[0]
  const file = path === '/reminders' || path === '/reminders/'
    ? remindersLanding
    : path === '/reminders/samples' || path === '/reminders/samples/'
      ? reminderSamples
      : path === '/reminders/samples/cards' || path === '/reminders/samples/cards/'
        ? reminderSampleCards
        : ''
  if (!file) {
    next()
    return
  }
  res.statusCode = 200
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end(readFileSync(file))
}

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  plugins: [
    react(),
    {
      name: 'copy-spa-fallback',
      closeBundle() {
        copyFileSync('dist/index.html', 'dist/404.html')
      },
    },
    {
      name: 'reminders-landing',
      configureServer(server) {
        server.middlewares.use(serveRemindersLanding)
      },
      configurePreviewServer(server) {
        server.middlewares.use(serveRemindersLanding)
      },
    },
  ],
  server: {
    host: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            const origin =
              (typeof req.headers.origin === 'string' && req.headers.origin) ||
              (req.headers.referer ? new URL(String(req.headers.referer)).origin : '')
            if (origin) {
              proxyReq.setHeader('Origin', origin)
              proxyReq.setHeader('X-Frontend-Origin', origin)
            }
          })
        },
      },
      '^/c/': 'http://localhost:8787',
    },
  },
})
