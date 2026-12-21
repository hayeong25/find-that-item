import type { ReactNode } from 'react';
import Link from 'next/link';
import FavoriteForm from '../app/account/favorites/FavoriteForm';
import { loginHref, safeReturnPath } from '../app/account/return-path';
import { getSession } from '../server/auth';
import { getFavoriteKey, getFavoriteKeys } from '../server/favorites';
import ProductImage from './ProductImage';
import type { ProductSummary } from './product-summary';

const priceFormatter = new Intl.NumberFormat('ko-KR');
const deadlineFormatter = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
});

export default function ProductCard({ product, favorite }: { product: ProductSummary; favorite?: ReactNode }) {
  const offer = [
    product.discountPercent && `${product.discountPercent}% 할인`,
    product.endsAt && `${deadlineFormatter.format(new Date(product.endsAt))} 마감`,
  ].filter(Boolean).join(' · ');
  return (
    <article className="product-card">
      <ProductImage key={product.imageUrl} src={product.imageUrl} />
      <div className="product-body">
        <p className="product-source">{product.source}{product.affiliate ? ' · 제휴 링크' : ''}</p>
        <h3>{product.name}</h3>
        <p className={product.priceKrw ? 'product-price' : 'product-price-unknown'}>
          {product.priceKrw ? `${priceFormatter.format(product.priceKrw)}원` : '판매처에서 가격 확인'}
        </p>
        {offer && <p className="product-source">{offer}</p>}
        <div className="product-actions">
          <a href={product.detailUrl} target="_blank" rel={product.affiliate ? 'noopener noreferrer sponsored' : 'noopener noreferrer'}
            aria-label={`${product.name} 상품 보러 가기`}>상품 보러 가기 <span aria-hidden="true">↗</span></a>
          {favorite}
        </div>
      </div>
    </article>
  );
}

type ShelfProps = {
  id: string;
  title: string;
  products: ProductSummary[];
  returnTo: string;
  children?: ReactNode;
};

export async function ProductShelf({ id, title, children, products, returnTo }: ShelfProps) {
  const items = products.flatMap((product) => product.favorite ? [product.favorite] : []);
  const session = items.length ? await getSession() : null;
  const favorites = session && await getFavoriteKeys(session.user.id, items).catch(() => null);
  const path = safeReturnPath(returnTo);

  function favoriteControl({ favorite: item, name }: ProductSummary) {
    if (!item || !returnTo) return null;
    if (!session) return <Link href={loginHref(path)} aria-label={`${name} 로그인하고 찜하기`}>로그인하고 찜하기</Link>;
    if (!favorites) return null;
    const favoriteId = favorites.get(getFavoriteKey(item));
    return favoriteId
      ? <FavoriteForm returnTo={path} favoriteId={favoriteId} productName={name} />
      : <FavoriteForm returnTo={path} item={item} productName={name} />;
  }
  return (
    <section className="product-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
      {!!products.length && (
        <ul className="product-grid">
          {products.map((product) => (
            <li key={product.key}>
              <ProductCard product={product} favorite={favoriteControl(product)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
