import type { ReactNode } from 'react';
import type { Category } from '../server/products/repository';
import { maxSearchLength } from '../server/products/search-products';

type Props = { categories: Category[]; keyword?: string; selected?: string; booksOnly?: boolean; children?: ReactNode };

export default function ProductSearchPanel({ categories, keyword = '', selected = '', booksOnly = false, children }: Props) {
  const groups = Map.groupBy(categories, (category) => category.parent_id);
  const selectable = booksOnly ? categories.filter(({ level }) => level === 3) : categories;

  return (
    <section className="search-panel" aria-labelledby="search-title">
      <h1 id="search-title">{booksOnly ? '예스24 도서 검색' : '상품 검색'}</h1>
      <form className="search-form" role="search" action="/search" method="get">
        <label className="search-keyword">
          <span>검색어</span>
          <input name="q" type="search" defaultValue={keyword} maxLength={maxSearchLength} required={booksOnly}
            placeholder={booksOnly ? '도서명이나 저자 이름' : '상품명 또는 도서명'} />
        </label>
        {selectable.length > 0 && <label className="search-category">
          <span>카테고리</span>
          <select name="category" defaultValue={selectable.some(({ id }) => id === selected) ? selected : ''}>
            <option value="">{booksOnly ? '도서 전체' : '전체 카테고리'}</option>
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
        <button className="button button-primary" type="submit">검색</button>
      </form>
      {children}
    </section>
  );
}
