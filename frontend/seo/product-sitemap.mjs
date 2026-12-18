import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { productUrl } from '../src/helper/productUrl.mjs';

const namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const declaration = '<?xml version="1.0" encoding="UTF-8"?>\n';
const openSet = declaration + `<urlset xmlns="${namespace}">\n`;
const closeSet = '</urlset>\n';
// Stay below 50 MiB even when CDK expands the preview origin in all 50,000 URLs.
const maxPartBytes = 45 * 1024 * 1024;

function escapeXml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function storefrontOrigin(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('PUBLIC_BASE_URL must be an HTTP or HTTPS storefront origin.');
  }
  return url.origin;
}

async function* activeProducts({ apiMode, apiOrigin, publicDir }) {
  if (apiMode !== 'api') {
    const catalog = JSON.parse(await readFile(path.join(publicDir, 'data/catalog/products.json'), 'utf8'));
    yield* catalog.filter((p) => (p.status ?? 'active') === 'active');
    return;
  }

  const cursors = new Set();
  let cursor = null;
  do {
    const url = new URL('/api/products/slugs', apiOrigin);
    url.searchParams.set('limit', '100');
    url.searchParams.set('include', 'updatedAt');
    if (cursor !== null) url.searchParams.set('cursor', cursor);
    const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`GET /api/products/slugs returned HTTP ${response.status}.`);
    const { items, nextCursor } = await response.json();
    if (!Array.isArray(items) || (nextCursor !== null && (typeof nextCursor !== 'string' || !nextCursor))) {
      throw new Error('Invalid product slug page.');
    }
    if (cursors.has(nextCursor)) throw new Error('Repeated product slug cursor.');
    yield* items;
    cursor = nextCursor;
    cursors.add(cursor);
  } while (cursor !== null);
}

export async function buildProductSitemaps(options, renderProduct) {
  const { origin, prefixes, publicDir } = options;
  const seenSlugs = new Set();
  const chunks = [];
  let entries = [];
  let bytes = Buffer.byteLength(openSet + closeSet);
  for await (const product of activeProducts(options)) {
    if (typeof product?.slug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(product.slug)) {
      throw new Error('Invalid product slug in sitemap input.');
    }
    if (seenSlugs.has(product.slug)) continue;
    seenSlugs.add(product.slug);
    if (renderProduct) await renderProduct(product);
    const modified = product.updatedAt ? `<lastmod>${new Date(product.updatedAt).toISOString()}</lastmod>` : '';
    for (const prefix of prefixes) {
      const loc = origin + productUrl(product, prefix);
      const entry = `  <url><loc>${escapeXml(loc)}</loc>${modified}</url>\n`;
      const size = Buffer.byteLength(entry);
      if (loc.length >= 2048) throw new Error('Product URL exceeds the sitemap protocol length limit.');
      if (entries.length === 50_000 || bytes + size > maxPartBytes) {
        chunks.push(openSet + entries.join('') + closeSet);
        entries = [];
        bytes = Buffer.byteLength(openSet + closeSet);
      }
      entries.push(entry);
      bytes += size;
    }
  }
  chunks.push(openSet + entries.join('') + closeSet);

  const files = {};
  if (chunks.length === 1) {
    files['sitemap.xml'] = chunks[0];
  } else {
    const links = chunks.map((source, i) => {
      const name = `sitemap-${i + 1}.xml`;
      files[name] = source;
      return `  <sitemap><loc>${escapeXml(origin + '/' + name)}</loc></sitemap>\n`;
    });
    files['sitemap.xml'] = declaration + `<sitemapindex xmlns="${namespace}">\n${links.join('')}</sitemapindex>\n`;
  }
  const robots = await readFile(path.join(publicDir, 'robots.txt'), 'utf8');
  files['robots.txt'] = `${robots.trimEnd()}\n\nSitemap: ${origin}/sitemap.xml\n`;
  return files;
}
