import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    process.env.VITE_LOCAL_CHATGPT === 'true' && {
      name: 'omit-local-analytics',
      transformIndexHtml: {
        order: 'pre',
        handler: html => html.replace(/<!-- analytics-start -->[\s\S]*?<!-- analytics-end -->/, ''),
      },
    },
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: {
        enabled: true,
      },
      manifestFilename: 'manifest.json',
      includeAssets: ['favicon.png', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'ZenovaX — Peer Mentoring',
        short_name: 'ZenovaX',
        description: 'Book 1-on-1 peer mentoring sessions with senior students. Get help with academics, projects, placements, and more.',
        theme_color: '#C9C7F5',
        background_color: '#F5F6FA',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        navigateFallback: '/index.html',
      },
    }),
  ],
  server: {
    port: process.env.PORT ? Number(process.env.PORT) : 5173,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-ui': ['lucide-react'],
          'monaco': ['@monaco-editor/react'],
          'qr': ['html5-qrcode', 'react-qr-code'],
          'syntax': ['react-syntax-highlighter'],
          'katex': ['katex', 'rehype-katex'],
          'three': ['three'],
        },
      },
    },
    chunkSizeWarningLimit: 1000,
  },
})
