import { existsSync } from 'node:fs'
import path from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import { pages } from './src/app/routes'

// Copy each standalone map directory once, including its data and nested pages.
const mapDirs = new Set<string>()
for (const page of pages) {
  const file = 'src' in page ? page.src.slice(1) : `src/app/${page.component}.tsx`
  if (!existsSync(file)) throw new Error(`Missing page for ${page.path}: ${file}`)
  if ('src' in page) mapDirs.add(file.split('/')[1])
}

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  plugins: [
    react(),
    {
      name: 'github-pages-route-entries',
      apply: 'build',
      // GitHub Pages serves directory indexes for direct visits and reloads.
      generateBundle: {
        order: 'post',
        handler(_, bundle) {
          const index = bundle['index.html']
          if (index?.type !== 'asset') this.error('Missing built index.html')
          const seen = new Set<string>()
          for (const { path: route } of pages) {
            if (!/^([/][a-zA-Z0-9_-]+)+$/.test(route) || seen.has(route.toLowerCase())) {
              this.error('Invalid or duplicate static route: ' + route)
            }
            seen.add(route.toLowerCase())
            this.emitFile({
              type: 'asset',
              fileName: route.slice(1) + '/index.html',
              source: index.source,
            })
          }
        },
      },
    },
    tailwindcss(),
    viteStaticCopy({
      targets: [
        ...Array.from(mapDirs, dir => ({ src: 'src/' + dir, dest: 'src' })),
        { src: 'src/mapbox', dest: 'src' },
        { src: 'favicon.ico', dest: '.' },
      ],
    }),
  ],
  base: '/',
  server: {
    host: true,
    port: 5180,
    strictPort: true,
  },
})
