import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { buildProductSitemaps, storefrontOrigin } from './seo/product-sitemap.mjs';

export default defineConfig(({ mode }) => {
  const settings = loadEnv(mode, process.cwd(), ['VITE_API_MODE', 'PUBLIC_BASE_URL', 'ENABLED_LOCALES', 'DEFAULT_LOCALE']);
  const [defaultLocale] = Intl.getCanonicalLocales(settings.DEFAULT_LOCALE || 'en');
  const enabled = (settings.ENABLED_LOCALES || 'en,es').split(',').map((s) => s.trim()).filter(Boolean);
  const locales = Intl.getCanonicalLocales([defaultLocale, ...enabled]);
  const prefixes = locales.map((locale) => locale === defaultLocale ? '' : '/' + locale);
  let publicDir;
  const sitemap = {
    name: 'product-sitemap',
    apply: 'build',
    configResolved(config) { publicDir = config.publicDir; },
    async generateBundle() {
      const files = await buildProductSitemaps({
        apiMode: settings.VITE_API_MODE, publicDir, prefixes,
        origin: storefrontOrigin(settings.PUBLIC_BASE_URL || 'http://localhost:4173'),
        apiOrigin: settings.PUBLIC_BASE_URL || 'http://127.0.0.1:8000',
      });
      for (const [fileName, source] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
  return {
    plugins: [react(), sitemap],
    define: { __PRODUCT_LOCALE_PREFIXES__: JSON.stringify(prefixes) },
    server: {
      port: 3000,
      host: '127.0.0.1',
      proxy: { '/api': 'http://127.0.0.1:8000' },
    },
    // Hashed bundles go to build/static/, which infra/ uploads with a one-year cache.
    build: { outDir: 'build', assetsDir: 'static', sourcemap: false },
    css: { preprocessorOptions: { scss: { quietDeps: true, silenceDeprecations: ['import', 'global-builtin', 'color-functions', 'mixed-decls', 'legacy-js-api'] } } },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: './src/setupTests.js',
      css: false,
      server: { deps: { inline: [/react-router/] } },
    },
  };
});
