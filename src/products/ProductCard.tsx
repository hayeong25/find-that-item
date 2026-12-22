import type { ReactNode } from 'react';
import Link from 'next/link';
import FavoriteForm from '../app/account/favorites/FavoriteForm';
import { loginHref, safeReturnPath } from '../app/account/return-path';
import { getSession } from '../server/auth';
import { getFavoriteKey, getFavoriteKeys } from '../server/favorites';
import ProductImage from './ProductImage';
import type { ProductSummary } from './product-summary';
import Icon from '../app/Icon';
import { formatDisplayText } from '../app/display-text';

const priceFormatter = new Intl.NumberFormat('ko-KR');
const deadlineFormatter = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
});

export default function ProductCard({ product, favorite }: { product: ProductSummary; favorite?: ReactNode }) {
  const name = formatDisplayText(product.name);
  const offer = [
    product.discountPercent && `${product.discountPercent}% 할인`,
    product.endsAt && `${deadlineFormatter.format(new Date(product.endsAt))} 마감`,
  ].filter(Boolean).join(', ');
  return (
    <article className="product-card">
      <div className="product-media">
        <ProductImage key={product.imageUrl} src={product.imageUrl} />
        {offer && <p className="offer-badge">{offer}</p>}
        {favorite && <div className="product-favorite">{favorite}</div>}
      </div>
      <div className="product-body">
        <p className="product-source">{formatDisplayText(product.source)}{product.affiliate && <span className="affiliate-badge">제휴 링크</span>}</p>
        <h3><a href={product.detailUrl} target="_blank" rel={product.affiliate ? 'noopener noreferrer sponsored' : 'noopener noreferrer'}
          aria-label={`${name} 상품 보러 가기`}>{name}</a></h3>
        <p className={product.priceKrw !== null ? 'product-price' : 'product-price-unknown'}>
          {product.priceKrw !== null ? `${priceFormatter.format(product.priceKrw)}원` : '가격 정보 없음 (판매처에서 확인)'}
        </p>
      </div>
    </article>
  );
}

type ShelfProps = {
  id: string;
  title: ReactNode;
  action?: ReactNode;
  hideTitle?: boolean;
  products: ProductSummary[];
  returnTo: string;
  children?: ReactNode;
};

export async function ProductShelf({ id, title, action, hideTitle, children, products, returnTo }: ShelfProps) {
  const items = products.flatMap((product) => product.favorite ? [product.favorite] : []);
  const session = items.length ? await getSession() : null;
  const favorites = session && await getFavoriteKeys(session.user.id, items).catch(() => null);
  const path = safeReturnPath(returnTo);

  function favoriteControl({ favorite: item, name }: ProductSummary) {
    if (!item || !returnTo) return null;
    if (!session) return <Link href={loginHref(path)} className="favorite-button" aria-label={`${formatDisplayText(name)} 로그인하고 찜하기`}><Icon name="heart" /></Link>;
    if (!favorites) return null;
    const favoriteId = favorites.get(getFavoriteKey(item));
    return favoriteId
      ? <FavoriteForm returnTo={path} favoriteId={favoriteId} productName={name} />
      : <FavoriteForm returnTo={path} item={item} productName={name} />;
  }
  return (
    <section className="product-section" aria-labelledby={id}>
      <div className={hideTitle ? 'sr-only' : 'section-heading'}>
        <h2 id={id}>{title}</h2>
        {action}
      </div>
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
