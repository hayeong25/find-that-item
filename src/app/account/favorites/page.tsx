import Link from 'next/link';
import { redirect } from 'next/navigation';
import ProductCard from '../../../products/ProductCard';
import { getSession } from '../../../server/auth';
import { listFavorites } from '../../../server/favorites';
import { favoritesPageNumber, favoritesPath, loginHref } from '../return-path';
import FavoriteForm from './FavoriteForm';
import SiteHeader from '../../SiteHeader';

export const dynamic = 'force-dynamic';

export default async function FavoritesPage({ searchParams }: PageProps<'/account/favorites'>) {
  const pageNumber = favoritesPageNumber((await searchParams).page);
  const returnTo = favoritesPath(pageNumber);
  const session = await getSession();
  if (!session) redirect(loginHref(returnTo));

  const favorites = await listFavorites(session.user.id, pageNumber).catch(() => null);
  const hasPreviousPage = pageNumber > 1;

  return (
    <>
      <SiteHeader returnTo={returnTo} />
      <main id="main" className="page-shell account-page">
      <h1>내 관심 상품</h1>
      {!favorites && <p role="alert">관심 상품 목록을 불러올 수 없습니다.</p>}
      {favorites?.items.length === 0 && (
        hasPreviousPage
          ? <p>이 페이지에 관심 상품이 없습니다. <Link href={favoritesPath(1)}>첫 페이지로</Link></p>
          : <p>등록된 관심 상품이 없습니다. <Link href="/">상품 찾아보기</Link></p>
      )}
      {favorites && favorites.items.length > 0 && (
        <ul className="favorites-list">
          {favorites.items.map(({ id: favoriteId, product }) => (
            <li key={favoriteId}>
              {product
                ? <ProductCard product={product} favorite={<FavoriteForm returnTo={returnTo} favoriteId={favoriteId} productName={product.name} />} />
                : <>
                    <p>현재 상품 정보를 확인할 수 없음</p>
                    <FavoriteForm returnTo={returnTo} favoriteId={favoriteId} />
                  </>}
            </li>
          ))}
        </ul>
      )}
      {favorites && (hasPreviousPage || favorites.hasNextPage) && (
        <nav aria-label="관심 상품 페이지" className="account-nav">
          {hasPreviousPage && <Link href={favoritesPath(pageNumber - 1)} rel="prev" prefetch={false}>이전</Link>}
          <span>{pageNumber}페이지</span>
          {favorites.hasNextPage && <Link href={favoritesPath(pageNumber + 1)} rel="next" prefetch={false}>다음</Link>}
        </nav>
      )}
      </main>
    </>
  );
}
