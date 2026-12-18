export const productUrl = ({ slug, id }, localePrefix = '') => slug
  ? `${localePrefix}/p/${encodeURIComponent(slug)}`
  : `/product-details?id=${encodeURIComponent(id)}`;
