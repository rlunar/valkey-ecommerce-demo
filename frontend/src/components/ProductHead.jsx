import React from 'react';
import { CURRENCIES } from '../helper/currency';
import { productUrl } from '../helper/productUrl.mjs';
import { imagePath, productQuantity } from '../helper/productData.mjs';

export function scriptJson(value) {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

export default function ProductHead({ detail, origin, prefix, prefixes, defaultLocale, currency, staticHead }) {
  const { product, live } = detail;
  const url = origin + productUrl(product, prefix);
  const title = product.name + ' | ValkeyMarket';
  const description = product.shortDescription || product.description;
  const primary = product.images.find((img) => img.isPrimary) ?? product.images[0];
  const image = imagePath(primary, true);
  const absoluteImage = image && new URL(image, origin + '/').href;
  const priceCurrency = live ? product.price.currency : currency;
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency: priceCurrency }).resolvedOptions().maximumFractionDigits;
  const amount = live ? product.price.amount / 10 ** digits : product.price.amount * CURRENCIES[currency].rate;
  const quantity = productQuantity(product, live);
  const schema = {
    '@context': 'https://schema.org', '@type': 'Product', name: product.name, sku: product.sku,
    description, image: absoluteImage, url,
    offers: {
      '@type': 'Offer', url, priceCurrency,
      price: amount.toLocaleString('en-US', { useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits }),
      availability: quantity == null ? undefined : 'https://schema.org/' + (quantity > 0 ? 'InStock' : 'OutOfStock'),
    },
  };
  const mark = staticHead ? { 'data-page-meta': '' } : {};
  return <>
    <title {...mark}>{title}</title>
    <meta {...mark} name="title" content={title} />
    <meta {...mark} name="description" content={description} />
    <link {...mark} rel="canonical" href={url} />
    {prefixes.map((p) => <link {...mark} key={p} rel="alternate" hrefLang={p.slice(1) || defaultLocale} href={origin + productUrl(product, p)} />)}
    <meta {...mark} property="og:type" content="product" />
    <meta {...mark} property="og:title" content={title} />
    <meta {...mark} property="og:description" content={description} />
    <meta {...mark} property="og:url" content={url} />
    {absoluteImage && <meta {...mark} property="og:image" content={absoluteImage} />}
    <script {...mark} type="application/ld+json" dangerouslySetInnerHTML={{ __html: scriptJson(schema) }} />
  </>;
}
