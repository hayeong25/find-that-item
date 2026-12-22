import type { ReactNode } from 'react';
import type { Category } from '../server/products/repository';
import { maxSearchLength } from '../server/products/search-products';
import Icon from '../app/Icon';
import { featuredSearchCategories } from './search-categories';

type Props = { categories: Category[]; keyword?: string; selected?: string; booksOnly?: boolean; home?: boolean; children?: ReactNode };

export default function ProductSearchPanel({ categories, keyword = '', selected = '', booksOnly = false, home = false, children }: Props) {
  const groups = Map.groupBy(categories, (category) => category.parent_id);
  const selectable = booksOnly ? categories.filter(({ level }) => level === 3) : categories;
  const featured = featuredSearchCategories(booksOnly);
  const activeCategory = featured.some(({ value }) => value === selected) || selectable.some(({ id }) => id === selected);

  return (
    <section className={`search-panel${home ? ' home-search' : ''}`} aria-labelledby="search-title">
      <div className="shell">
        <h1 id="search-title" className={home ? undefined : 'sr-only'}>
          {home ? (booksOnly ? '예스24 도서 검색' : '국내 최저가 상품·도서, 딱 한 번에') : '검색 결과'}
        </h1>
        <form className="search-form" role="search" action="/search" method="get" key={`${keyword}:${selected}`}>
          <label className="search-keyword">
            <span className="sr-only">검색어</span>
            <Icon name="search" />
            <input name="q" type="search" defaultValue={keyword} maxLength={maxSearchLength} required={booksOnly}
              placeholder="상품명, 도서명, 브랜드 검색" />
          </label>
          {(!home || booksOnly) && <label className="search-category">
            <span className="sr-only">카테고리</span>
            <select name="category" defaultValue={activeCategory ? selected : ''}>
              <option value="">전체 카테고리</option>
              {featured.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              {groups.get(null)?.map((root) => (
                <optgroup key={root.id} label={booksOnly ? '도서' : root.name}>
                  {!booksOnly && <option value={root.id}>{root.name} 전체</option>}
                  {groups.get(root.id)?.flatMap((group) => [
                    ...(!booksOnly ? [<option key={group.id} value={group.id}>{group.name} 전체</option>] : []),
                    ...(groups.get(group.id) ?? []).map((leaf) => (
                      <option key={leaf.id} value={leaf.id}>{booksOnly ? leaf.name : `${group.name} / ${leaf.name}`}</option>
                    )),
                  ])}
                </optgroup>
              ))}
            </select>
          </label>}
          <button className="button button-primary" type="submit">{home ? '검색하기' : '다시 검색'}</button>
          {home && !booksOnly && <fieldset className="search-chips">
            <legend className="sr-only">카테고리</legend>
            <span aria-hidden="true">카테고리</span>
            {[{ value: '', label: '전체' }, ...featured].map(({ value, label }) => (
              <label className="chip-option" key={value}>
                <input className="sr-only" type="radio" name="category" value={value} defaultChecked={value === ''} />
                <span className="chip">{label}</span>
              </label>
            ))}
          </fieldset>}
        </form>
        {children}
      </div>
    </section>
  );
}
