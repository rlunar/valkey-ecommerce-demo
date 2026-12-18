import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { productUrl } from '../helper/catalog';
import { useCurrency } from '../helper/currency';
import { loadProductDetail } from '../helper/productDetail';
import BreadcrumbTwo from './BreadcrumbTwo';
import NewArrivalTwo from './NewArrivalTwo';
import ProductDetailsView from './ProductDetailsView';
import ProductHead from './ProductHead';

function BrowserProductHead({ detail, prefix, currency }) {
  const lang = prefix.slice(1) || __PRODUCT_DEFAULT_LOCALE__;
  useLayoutEffect(() => {
    const staticTags = [...document.head.querySelectorAll('[data-page-meta]')];
    const template = document.querySelector('#default-page-meta');
    const defaults = template ? [...template.content.children].map((tag) => tag.cloneNode(true)) : staticTags;
    const previousLang = template ? __PRODUCT_DEFAULT_LOCALE__ : document.documentElement.lang;
    staticTags.forEach((tag) => tag.remove());
    document.documentElement.lang = lang;
    return () => {
      document.head.append(...defaults);
      document.documentElement.lang = previousLang;
    };
  }, [lang]);
  return createPortal(<ProductHead detail={detail} prefix={prefix} currency={detail.currency ?? currency}
    origin={__PUBLIC_ORIGIN__ ?? window.location.origin} prefixes={__PRODUCT_LOCALE_PREFIXES__}
    defaultLocale={__PRODUCT_DEFAULT_LOCALE__} />, document.head);
}

function ResolvedProductPage({ slug, id, currency, locale, localePrefix }) {
  const snapshot = useMemo(() => {
    const data = document.getElementById('product-snapshot');
    if (!slug || !data) return null;
    const saved = JSON.parse(data.textContent);
    return saved.pathname === productUrl({ slug }, localePrefix) ? saved.detail : null;
  }, [slug, localePrefix]);
  const [detail, setDetail] = useState(snapshot);
  const { search, hash } = useLocation();
  useEffect(() => {
    const controller = new AbortController();
    loadProductDetail({ slug, id, currency, locale, snapshot, signal: controller.signal }).then(
      (result) => { if (!controller.signal.aborted) setDetail(result); },
      (error) => { if (!controller.signal.aborted) setDetail({ error }); },
    );
    return () => controller.abort();
  }, [slug, id, currency, locale, snapshot]);

  const missing = detail?.product === null;
  useEffect(() => {
    if (!missing) return;
    const robots = document.querySelector('meta[name="robots"]');
    if (!robots) return;
    const previous = robots.content;
    robots.content = 'noindex, follow';
    return () => { robots.content = previous; };
  }, [missing]);

  if (!slug && detail?.product?.slug && (id || import.meta.env.VITE_API_MODE === 'api')) {
    const query = new URLSearchParams(search);
    query.delete('id');
    return <Navigate replace to={{ pathname: productUrl(detail.product), search: query.toString(), hash }} />;
  }
  return <>
    {slug && detail?.product && <BrowserProductHead detail={detail} prefix={localePrefix} currency={currency} />}
    <BreadcrumbTwo product={detail?.product} breadcrumbs={detail?.breadcrumbs} />
    {detail?.offline && <p role="status" className="container">The shop is offline. Showing saved product details.</p>}
    <ProductDetailsView detail={detail} />
    {detail?.product && <NewArrivalTwo product={detail.product} localePrefix={localePrefix} />}
  </>;
}

export default function ProductPageContent({ locale }) {
  const { slug } = useParams();
  const [query] = useSearchParams();
  const id = slug == null ? query.get('id') : null;
  const currency = useCurrency();
  return (
    <ResolvedProductPage
      key={JSON.stringify([slug, id, currency, locale])}
      slug={slug}
      id={id}
      currency={currency}
      locale={locale ?? navigator.language}
      localePrefix={locale ? '/' + locale : ''}
    />
  );
}
