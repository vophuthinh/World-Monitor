import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { type HtmlTagDescriptor, type Plugin, defineConfig } from 'vite';

/**
 * Injects `<link rel="preload" as="font" type="font/woff2" crossorigin>` for the two primary
 * body subsets (`IBM Plex Sans` 400 Latin + Vietnamese) so font download starts in parallel
 * with CSS instead of waiting for stylesheet discovery + layout cascade.
 */
function preloadCriticalWoff2Fonts(): Plugin {
  return {
    name: 'preload-critical-woff2-fonts',
    enforce: 'post',
    transformIndexHtml(_html, ctx) {
      if (!ctx.bundle) return [];
      const tags: HtmlTagDescriptor[] = [];
      for (const fileName of Object.keys(ctx.bundle)) {
        if (
          fileName.endsWith('.woff2') &&
          (fileName.includes('ibm-plex-sans-latin-400-normal') ||
            fileName.includes('ibm-plex-sans-vietnamese-400-normal'))
        ) {
          tags.push({
            tag: 'link',
            attrs: {
              rel: 'preload',
              href: `/${fileName}`,
              as: 'font',
              type: 'font/woff2',
              crossorigin: '',
            },
            injectTo: 'head',
          });
        }
      }
      return tags;
    },
  };
}

export default defineConfig({
  root: resolve(__dirname),
  plugins: [react(), tailwindcss(), preloadCriticalWoff2Fonts()],
  resolve: {
    alias: {
      '@shared': resolve(__dirname, '../shared'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: resolve(__dirname, '../dist/client'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    target: 'es2023',
    modulePreload: {
      resolveDependencies(_filename, deps) {
        return deps.filter(
          (dep) => !dep.includes('vendor-charts') && !dep.includes('vendor-orbital'),
        );
      },
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/maplibre-gl')) return 'maplibre';
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (
            id.includes('node_modules/lightweight-charts') ||
            id.includes('node_modules/fancy-canvas')
          ) {
            return 'vendor-charts';
          }
          if (id.includes('node_modules/satellite.js')) return 'vendor-orbital';
          return undefined;
        },
      },
    },
  },
});
