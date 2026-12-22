import { ProductShelf } from '../products/ProductCard';
import { listCategories, listHomeProducts } from '../server/products/repository';
import ProductSearchPanel from '../products/ProductSearchForm';
import { isAdpickDisabled } from '../server/products/adpick';
import { bookSearchCategories } from '../server/products/search-products';
import Link from 'next/link';
import Icon from './Icon';
import SiteHeader from './SiteHeader';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const booksOnly = isAdpickDisabled();
  const [categories, productLists] = await Promise.all([
    listCategories().catch(() => null),
    booksOnly ? null : listHomeProducts().catch(() => null),
  ]);
  const filters = booksOnly ? bookSearchCategories(categories ?? []) : categories ?? [];

  return (
    <>
      <SiteHeader />
      <main id="main" className="home">
        <ProductSearchPanel categories={filters} booksOnly={booksOnly} home>
          {!categories && <p className="notice" role="status">카테고리를 불러오지 못했습니다.</p>}
        </ProductSearchPanel>
        {!booksOnly && <div className="shell home-shelves">
          {(['hotdeal', 'recommended'] as const).map((id) => {
            const hotdeal = id === 'hotdeal';
            const products = productLists?.[id] ?? [];
            return (
              <ProductShelf key={id} id={id} title={hotdeal ? <>오늘의 핫딜{products.some(({ endsAt }) => endsAt) &&
                <span className="section-badge">마감 임박</span>}</> : '추천 상품 및 도서'}
                action={hotdeal
                  ? <Link className="text-action" href="/search?browse=1">전체 결과 보기 <Icon name="right" /></Link>
                  : <span className="section-note">검색량이 많은 인기 항목</span>}
                products={products.slice(0, 4)} returnTo="/">
                {!products.length && <p className="notice">{productLists ? '현재 표시할 상품이 없습니다.' : '상품을 불러오지 못했습니다.'}</p>}
              </ProductShelf>
            );
          })}
        </div>}
      </main>
      <footer className="site-footer">
        <div className="shell footer-inner">
          <span>딱찾템 · 국내 온라인 상품·도서 출처 탐색 서비스 (구매는 외부 판매처에서 진행됩니다)</span>
          <span>일부 결과는 제휴 링크를 포함할 수 있습니다</span>
        </div>
      </footer>
    </>
  );
}
