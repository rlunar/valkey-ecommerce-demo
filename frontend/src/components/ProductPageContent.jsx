import { useEffect, useState } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { productUrl } from '../helper/catalog';
import { useCurrency } from '../helper/currency';
import { loadProductDetail } from '../helper/productDetail';
import BreadcrumbTwo from './BreadcrumbTwo';
import NewArrivalTwo from './NewArrivalTwo';
import ProductDetailsView from './ProductDetailsView';

function ResolvedProductPage({ slug, id, currency, locale, localePrefix }) {
  const [detail, setDetail] = useState(null);
  const { search, hash } = useLocation();
  useEffect(() => {
    const controller = new AbortController();
    loadProductDetail({ slug, id, currency, locale, signal: controller.signal }).then(
      (result) => { if (!controller.signal.aborted) setDetail(result); },
      (error) => { if (!controller.signal.aborted) setDetail({ error }); },
    );
    return () => controller.abort();
  }, [slug, id, currency, locale]);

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
