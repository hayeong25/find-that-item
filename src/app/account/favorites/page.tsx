import Link from 'next/link';
import { redirect } from 'next/navigation';
import ProductCard from '../../../products/ProductCard';
import { getSession } from '../../../server/auth';
import { listFavorites } from '../../../server/favorites';
import { favoritesPageNumber, favoritesPath, loginHref } from '../return-path';
import FavoriteForm from './FavoriteForm';
import Icon from '../../Icon';
import SiteHeader from '../../SiteHeader';

export const dynamic = 'force-dynamic';

export default async function FavoritesPage({ searchParams }: PageProps<'/account/favorites'>) {
  const pageNumber = favoritesPageNumber((await searchParams).page);
  const returnTo = favoritesPath(pageNumber);
  const session = await getSession();
  if (!session) redirect(loginHref(returnTo));

  const favorites = await listFavorites(session.user.id, pageNumber).catch(() => null);
  if (favorites && pageNumber > Math.max(1, favorites.totalPages)) {
    redirect(favoritesPath(Math.max(1, favorites.totalPages)));
  }
  const pageCount = favorites?.totalPages ?? 0;
  const firstPage = Math.max(1, Math.min(pageNumber - 2, pageCount - 4));
  const pages = Array.from({ length: Math.min(5, pageCount) }, (_, index) => firstPage + index);

  return (
    <>
      <SiteHeader returnTo={returnTo} />
      <main id="main" className="shell favorites-page">
        <div className="section-heading favorites-heading">
          <div><h1>내 관심 상품</h1>{favorites && <span>
            {favorites.total ? `총 ${favorites.total}개 (${pageNumber} / ${pageCount} 페이지)` : '0개'}
          </span>}</div>
          <Link href="/" className="text-action"><Icon name="search" />상품 더 찾아보기</Link>
        </div>
        {!favorites && <p className="notice" role="alert">관심 상품 목록을 불러올 수 없습니다.</p>}
        {favorites?.items.length === 0 && <section className="empty-state" aria-labelledby="favorites-empty-title">
          <span className="empty-icon"><Icon name="heart" /></span>
          <h2 id="favorites-empty-title">아직 찜한 상품이 없습니다</h2>
          <p>관심 있는 상품이나 도서를 찜해 한곳에서 비교해 보세요.</p>
          <Link className="button button-primary" href="/">상품 찾으러 가기</Link>
        </section>}
        {favorites && favorites.items.length > 0 && (
          <ul className="product-grid">
            {favorites.items.map(({ id: favoriteId, product }) => (
              <li key={favoriteId}>
                {product
                  ? <ProductCard product={product} favorite={<FavoriteForm returnTo={returnTo} favoriteId={favoriteId} productName={product.name} />} />
                  : <div className="product-card unavailable-product">
                      <p>현재 상품 정보를 확인할 수 없음</p>
                      <FavoriteForm returnTo={returnTo} favoriteId={favoriteId} />
                    </div>}
              </li>
            ))}
          </ul>
        )}
        {pageCount > 1 && (
          <nav aria-label="관심 상품 페이지" className="pagination">
            {pageNumber > 1
              ? <Link href={favoritesPath(pageNumber - 1)} className="button" rel="prev" prefetch={false} aria-label="이전 페이지"><Icon name="previous" /></Link>
              : <span className="button" aria-disabled="true"><Icon name="previous" /></span>}
            {pages.map((page) => <Link key={page} href={favoritesPath(page)} prefetch={false}
              aria-current={page === pageNumber ? 'page' : undefined} className={`button${page === pageNumber ? ' button-primary' : ''}`}>{page}</Link>)}
            {pageNumber < pageCount
              ? <Link href={favoritesPath(pageNumber + 1)} className="button" rel="next" prefetch={false} aria-label="다음 페이지"><Icon name="next" /></Link>
              : <span className="button" aria-disabled="true"><Icon name="next" /></span>}
          </nav>
        )}
      </main>
    </>
  );
}
