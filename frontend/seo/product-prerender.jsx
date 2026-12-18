import { readFile } from 'node:fs/promises';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import BreadcrumbTwo from '../src/components/BreadcrumbTwo';
import ProductDetailsView from '../src/components/ProductDetailsView';
import ProductHead, { scriptJson } from '../src/components/ProductHead';
import { bundledProductDetail } from '../src/helper/productData.mjs';
import { productUrl } from '../src/helper/productUrl.mjs';
import { ShopProvider } from '../src/helper/shop';
import { buildProductSitemaps } from './product-sitemap.mjs';

function snapshot({ product, breadcrumbs = [], vendor, live }, locale, currency) {
  const { id, slug, name, sku, shortDescription, description, attributes, features, tags, brand, price, ratings, inventory, images } = product;
  return {
    snapshot: true, live, locale, currency,
    product: {
      id, slug, name, sku, shortDescription, description, attributes, features, tags, brand,
      price: { currency: price.currency, amount: price.amount, compareAt: price.compareAt },
      ratings: { average: ratings.average, count: ratings.count },
      inventory: { quantity: inventory.quantity, reserved: inventory.reserved, warehouse: inventory.warehouse },
      images: images.map(({ url, objectKey, largeUrl, alt, isPrimary }) => ({ url, objectKey, largeUrl, alt, isPrimary })),
    },
    breadcrumbs: breadcrumbs.map(({ name, slug, path }) => ({ name, slug, path })),
    vendor: vendor && { name: vendor.name, logo: vendor.logo },
  };
}

async function liveDetail(apiOrigin, row, locale, currency) {
  const url = new URL('/api/products/by-slug/' + encodeURIComponent(row.slug), apiOrigin);
  url.searchParams.set('locale', locale);
  url.searchParams.set('currency', currency);
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`GET ${url.pathname} (${locale}) returned HTTP ${response.status}.`);
  const product = await response.json();
  if (product.id !== row.id || product.slug !== row.slug || product.status !== 'active') {
    throw new Error(`Unexpected product returned for ${url.pathname} (${locale}).`);
  }
  if (!product.name || !Number.isSafeInteger(product.price?.amount) || product.price.amount < 0 ||
      !/^[A-Z]{3}$/.test(product.price.currency)) {
    throw new Error(`Invalid public product name or price for ${url.pathname} (${locale}).`);
  }
  return { product, breadcrumbs: product.breadcrumbs, live: true };
}

export async function buildProductPages(options, template, emit) {
  const { origin, prefixes, defaultLocale, currency, publicDir } = options;
  const metaBlock = /<!--page-meta-->([\s\S]*?)<!--\/page-meta-->/;
  const root = '<div id="root"></div>';
  if (!metaBlock.test(template) || !template.includes(root)) throw new Error('Missing product render slot in built index.html.');
  const api = options.apiMode === 'api';
  const [categories, vendors] = api ? [] : await Promise.all(['categories', 'vendors'].map(async (name) =>
    JSON.parse(await readFile(path.join(publicDir, 'data/catalog', name + '.json'), 'utf8'))));
  let count = 0;
  const sitemaps = await buildProductSitemaps(options, async (row) => {
    await Promise.all(prefixes.map(async (prefix) => {
      const locale = prefix.slice(1) || defaultLocale;
      const pathname = productUrl(row, prefix);
      const result = api ? await liveDetail(options.apiOrigin, row, locale, currency) : bundledProductDetail(row, categories, vendors);
      const detail = snapshot(result, locale, currency);
      const head = renderToStaticMarkup(<ProductHead {...{ detail, origin, prefix, prefixes, defaultLocale, currency }} staticHead />);
      const body = renderToStaticMarkup(<StaticRouter location={pathname}><ShopProvider>
        <main><BreadcrumbTwo {...detail} /><ProductDetailsView detail={detail} /></main>
      </ShopProvider></StaticRouter>);
      const data = scriptJson({ pathname, detail });
      const html = template.replace('lang="en"', () => `lang="${locale}"`)
        .replace(root, () => `<div id="root">${body}<script type="application/json" id="product-snapshot">${data}</script></div>`)
        .replace(metaBlock, (_, defaults) => `<template id="default-page-meta">${defaults}</template>\n${head}`);
      emit(pathname.slice(1) + '/index.html', html);
      count++;
    }));
  });
  for (const [name, source] of Object.entries(sitemaps)) emit(name, source);
  return count;
}
