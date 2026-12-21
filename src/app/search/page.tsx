import Link from 'next/link';
import { ProductShelf } from '../../products/ProductCard';
import { maxSearchLength, searchProducts } from '../../server/products/search-products';
import ProductSearchPanel from '../../products/ProductSearchForm';

export const dynamic = 'force-dynamic';

export default async function SearchPage({ searchParams }: PageProps<'/search'>) {
  const {
    input: { keyword, category },
    categories,
    products,
    notices,
    submitted,
    valid,
    booksOnly,
    hasSearchCriteria,
    complete,
  } = await searchProducts(await searchParams);

  const query = new URLSearchParams();
  if (keyword) query.set('q', keyword);
  const unfilteredPath = query.size ? `/search?${query}` : '/search';
  if (category) query.set('category', category);
  const searchPath = query.size ? `/search?${query}` : '/search';

  return (
    <main id="main" className="page-shell">
      <ProductSearchPanel categories={categories} keyword={keyword.slice(0, maxSearchLength)} selected={category}
        booksOnly={booksOnly} />
      <ProductShelf id="results-title" title="검색 결과" products={products} returnTo={searchPath}>
        {notices.map((notice) => (
          <p key={notice} className="notice" role="status">{notice}</p>
        ))}
        {(!submitted || (valid && !hasSearchCriteria)) && <p className="notice">
          {booksOnly ? '도서명이나 저자 이름을 입력해 주세요.' : '검색어를 입력하거나 카테고리를 선택해 주세요.'}
        </p>}
        {submitted && hasSearchCriteria && complete && products.length === 0 &&
          <p className="notice">검색 조건에 맞는 상품이 없습니다.</p>}
        {category && keyword && products.length === 0 &&
          <p className="notice"><Link href={unfilteredPath}>전체 카테고리에서 다시 검색</Link></p>}
      </ProductShelf>
    </main>
  );
}
