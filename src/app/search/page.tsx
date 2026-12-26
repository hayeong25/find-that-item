import Link from 'next/link';
import { ProductShelf } from '../../products/ProductCard';
import ProductSearchPanel from '../../products/ProductSearchForm';
import { getSellerName } from '../../products/product-summary';
import { featuredSearchCategories } from '../../products/search-categories';
import { maxSearchLength, searchProducts } from '../../server/products/search-products';
import Icon from '../Icon';
import SiteHeader from '../SiteHeader';
import { formatDisplayText } from '../display-text';
import SearchSort from './SearchSort';

export const dynamic = 'force-dynamic';

export default async function SearchPage({ searchParams }: PageProps<'/search'>) {
  const params = await searchParams;
  const {
    input: { keyword, category }, categories, products, notices, submitted, valid, booksOnly, browse,
    hasSearchCriteria, categoryUnavailable, complete,
  } = await searchProducts(params);
  const sellers = [...new Set(products.map(getSellerName))];
  const requestedSource = typeof params.source === 'string' ? params.source : '';
  const sellerSelected = sellers.includes(requestedSource);
  const source = sellerSelected || products.some((product) => product.source === requestedSource) ? requestedSource : '';
  const sort = params.sort === 'price-asc' || params.sort === 'price-desc' ? params.sort : '';
  const sortDirection = sort === 'price-desc' ? -1 : 1;
  const visibleProducts = products.filter((product) => !source || (sellerSelected ? getSellerName(product) : product.source) === source);
  const visibleSellers = [...new Set(visibleProducts.map(getSellerName))];
  const activeSeller = source && visibleSellers.length === 1 ? visibleSellers[0] : source;
  if (sort) {
    visibleProducts.sort((a, b) => {
      if (a.priceKrw === null) return b.priceKrw === null ? 0 : 1;
      if (b.priceKrw === null) return -1;
      return (a.priceKrw - b.priceKrw) * sortDirection;
    });
  }

  const searchQuery = new URLSearchParams();
  if (keyword) searchQuery.set('q', keyword);
  if (category) searchQuery.set('category', category);
  if (browse) searchQuery.set('browse', '1');
  if (source) searchQuery.set('source', source);
  if (sort) searchQuery.set('sort', sort);

  function searchHref(changes: Record<string, string> = {}) {
    const query = new URLSearchParams(searchQuery);
    for (const [name, value] of Object.entries(changes)) {
      if (value) query.set(name, value);
      else query.delete(name);
    }
    return query.size ? `/search?${query}` : '/search';
  }

  const categoryLabel = featuredSearchCategories(booksOnly).find(({ value }) => value === category)?.label
    ?? categories.find(({ id }) => id === category)?.name;
  const empty = submitted && (categoryUnavailable || (hasSearchCriteria && complete)) && products.length === 0;
  const browsingAll = browse && !keyword && !category && !source && !sort;
  const searchPath = searchHref();
  const count = visibleProducts.length;

  return (
    <div className="search-layout">
      <SiteHeader returnTo={searchPath} />
      <main id="main" className="search-main">
        <ProductSearchPanel categories={categories} keyword={keyword.slice(0, maxSearchLength)} selected={category} booksOnly={booksOnly}>
          <div className="search-summary">
            <div className="search-criteria">
              <span>현재 검색 조건:</span>
              {categoryLabel && <Link className="filter-tag" href={searchHref({ category: '', source: '' })} aria-label="카테고리 제거">
                <span className="filter-tag-text">카테고리: {formatDisplayText(categoryLabel)}</span><Icon name="close" /></Link>}
              {keyword && <Link className="filter-tag" href={searchHref({ q: '', source: '' })} aria-label="검색어 제거" title={formatDisplayText(keyword)}>
                <span className="filter-tag-text">검색어: {formatDisplayText(keyword)}</span><Icon name="close" /></Link>}
            </div>
            <span>상품 {count}개</span>
          </div>
        </ProductSearchPanel>
        <div className={`shell search-content${empty ? ' search-content-empty' : ''}`}>
          {notices.map((notice) => <p key={notice} className="notice" role="status">{notice}</p>)}
          {!empty && !complete && !count && category && keyword && <p className="notice">
            <Link className="text-action" href={searchHref({ category: '', source: '' })}>전체 카테고리에서 다시 검색</Link>
          </p>}
          {!empty && (!submitted || (valid && !hasSearchCriteria)) && <p className="notice">
            {booksOnly ? '도서명이나 저자 이름을 입력해 주세요.' : '검색어를 입력하거나 카테고리를 선택해 주세요.'}
          </p>}
          {empty && <section className="empty-state search-empty" aria-labelledby="search-empty-title">
            <span className="empty-icon"><Icon name="emptySearch" /></span>
            <h2 id="search-empty-title">
              {browsingAll ? '현재 표시할 상품이 없습니다' : '조건에 맞는 상품이나 도서를 찾지 못했습니다'}
            </h2>
            <div className="empty-actions">
              {category && !categoryUnavailable && <Link className="button button-primary"
                href={searchHref({ category: '', source: '', browse: keyword ? '' : '1' })}>전체 카테고리에서 다시 찾기</Link>}
              {browsingAll
                ? <Link className="button" href="/">홈으로 돌아가기</Link>
                : <Link className="button" href={booksOnly ? '/search' : '/search?browse=1'}>
                    {booksOnly ? '새로 검색' : '검색 조건 초기화'}
                  </Link>}
            </div>
          </section>}
          {count > 0 && <>
            <div className="results-toolbar">
              <nav className="source-filters" aria-label="상품 판매처">
                {['', ...sellers].map((name) => <Link className="chip" aria-current={name === activeSeller ? 'true' : undefined}
                  key={name} href={searchHref({ source: name })}>{name ? formatDisplayText(name) : '전체 판매처'}</Link>)}
              </nav>
              <SearchSort path={searchPath} sort={sort} />
            </div>
            <ProductShelf id="results-title" title="검색 결과" hideTitle products={visibleProducts} returnTo={searchPath} />
          </>}
        </div>
      </main>
    </div>
  );
}
