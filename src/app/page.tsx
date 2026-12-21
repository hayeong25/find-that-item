import { ProductShelf } from '../products/ProductCard';
import { listCategories, listHomeProducts } from '../server/products/repository';
import ProductSearchPanel from '../products/ProductSearchForm';
import { isAdpickDisabled } from '../server/products/adpick';
import { bookSearchCategories } from '../server/products/search-products';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const booksOnly = isAdpickDisabled();
  const [categories, productLists] = await Promise.all([
    listCategories().catch(() => null),
    booksOnly ? null : listHomeProducts().catch(() => null),
  ]);
  const filters = booksOnly ? bookSearchCategories(categories ?? []) : categories ?? [];

  return (
    <main id="main" className="page-shell home">
      <ProductSearchPanel categories={filters} booksOnly={booksOnly}>
        {!categories && <p className="notice">카테고리를 불러오지 못했습니다.</p>}
      </ProductSearchPanel>
      {!booksOnly && (productLists ? (['recommended', 'hotdeal'] as const).map((id) => (
        <ProductShelf key={id} id={id} title={id === 'recommended' ? '추천 상품' : '핫딜'}
          products={productLists[id]} returnTo="/">
          {!productLists[id].length && <p className="notice">현재 표시할 상품이 없습니다.</p>}
        </ProductShelf>
      )) : <p className="notice">추천 상품과 핫딜을 불러오지 못했습니다.</p>)}
    </main>
  );
}
