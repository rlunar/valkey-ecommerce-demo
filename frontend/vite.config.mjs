import { defineConfig, loadEnv, runnerImport } from 'vite';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { storefrontOrigin } from './seo/product-sitemap.mjs';
import { serveProductPage } from './seo/product-preview.mjs';

export default defineConfig(({ mode }) => {
  const settings = loadEnv(mode, process.cwd(), ['VITE_API_MODE', 'PUBLIC_BASE_URL', 'ENABLED_LOCALES', 'DEFAULT_LOCALE', 'DEFAULT_CURRENCY']);
  const [defaultLocale] = Intl.getCanonicalLocales(settings.DEFAULT_LOCALE || 'en');
  const enabled = (settings.ENABLED_LOCALES || 'en,es').split(',').map((s) => s.trim()).filter(Boolean);
  const locales = Intl.getCanonicalLocales([defaultLocale, ...enabled]);
  const prefixes = locales.map((locale) => locale === defaultLocale ? '' : '/' + locale);
  const publicOrigin = settings.PUBLIC_BASE_URL ? storefrontOrigin(settings.PUBLIC_BASE_URL) : null;
  let publicDir;
  const prerender = {
    name: 'prerender-products',
    configResolved(config) { publicDir = config.publicDir; },
    configurePreviewServer({ config, middlewares }) {
      middlewares.use(serveProductPage(path.resolve(config.root, config.build.outDir)));
    },
    generateBundle: {
      order: 'post',
      async handler(_, bundle) {
        const start = performance.now();
        const { module: { buildProductPages } } = await runnerImport('/seo/product-prerender.jsx');
        const pages = await buildProductPages({
          apiMode: settings.VITE_API_MODE, publicDir, prefixes, defaultLocale,
          currency: (settings.DEFAULT_CURRENCY || 'USD').toUpperCase(),
          origin: publicOrigin || 'http://localhost:4173', apiOrigin: publicOrigin || 'http://127.0.0.1:8000',
        }, bundle['index.html'].source, (fileName, source) => this.emitFile({ type: 'asset', fileName, source }));
        this.info(`Prerendered ${pages} product pages in ${((performance.now() - start) / 1000).toFixed(1)} s.`);
      },
    },
  };
  return {
    plugins: [react(), prerender],
    define: {
      __PRODUCT_LOCALE_PREFIXES__: JSON.stringify(prefixes),
      __PRODUCT_DEFAULT_LOCALE__: JSON.stringify(defaultLocale),
      __PUBLIC_ORIGIN__: JSON.stringify(publicOrigin),
    },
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
