import type { ProductSummary } from '../../products/product-summary.ts';
import { isFeaturedSearchCategory, resolveSearchCategories, rootSearchCategories } from '../../products/search-categories.ts';
import { isCatalogId } from '../validation.ts';
import { listCategories, searchAdpick, type Category } from './repository.ts';
import { searchYes24 } from './yes24.ts';
import { parseYes24CategoryMap } from './yes24-category-map.ts';
import { isAdpickDisabled } from './adpick.ts';

export const maxSearchLength = 120;

type SearchParams = { q?: string | string[]; category?: string | string[]; browse?: string | string[] };

export function parseSearch(params: SearchParams) {
  const keyword = typeof params.q === 'string' ? params.q.trim().replace(/\s+/g, ' ') : '';
  const category = typeof params.category === 'string' ? params.category : '';
  return {
    keyword,
    category,
    invalidKeyword: Array.isArray(params.q) || keyword.length > maxSearchLength || keyword.includes('\0'),
    invalidCategory: Array.isArray(params.category) || Boolean(category && !isCatalogId(category) && !isFeaturedSearchCategory(category)),
  };
}

function leafIds(categories: Category[], category: Category): string[] {
  const ids = new Set([category.id]);
  const leaves = [];
  for (const child of categories) {
    if (child.parent_id && ids.has(child.parent_id)) ids.add(child.id);
    if (child.level === 3 && ids.has(child.id)) leaves.push(child.id);
  }
  return leaves;
}

function bookCategoryTree(categories: Category[]) {
  const root = categories.find((category) => category.level === 1 && category.name === '도서·문구');
  const book = categories.find((category) => category.parent_id === root?.id && category.name === '도서');
  return { root, book };
}

export function yes24SearchCategories(categories: Category[], selected?: Category) {
  if (!selected) return { enabled: true, mapping: null };
  const { root, book } = bookCategoryTree(categories);
  if (!book) return { enabled: false, mapping: null };
  if (selected.id === root?.id || selected.id === book.id) return { enabled: true, mapping: null };
  if (selected.parent_id !== book.id) return { enabled: false, mapping: null };

  try {
    const mapping = new Map<string, string>();
    for (const [classification, leaf] of parseYes24CategoryMap(process.env.YES24_CATEGORY_MAP_JSON)) {
      if (leaf === selected.name) mapping.set(classification, selected.id);
    }
    if (mapping.size) return { enabled: true, mapping };
  } catch {
    // 공급자 분류가 확인된 응답만 소분류에 포함한다.
  }
  return { enabled: false, mapping: null, unmapped: true };
}

export function bookSearchCategories(categories: Category[]) {
  const { root, book } = bookCategoryTree(categories);
  if (!book) return [];
  return categories.filter((category) => category.id === root?.id || category.id === book.id ||
    (category.parent_id === book.id && yes24SearchCategories(categories, category).enabled));
}

export async function searchProducts(params: SearchParams) {
  const input = parseSearch(params);
  const notices: string[] = [];
  const loadedCategories = await listCategories().catch(() => null);
  const hasCatalogCategories = Boolean(loadedCategories?.length);
  const categories = loadedCategories?.length ? loadedCategories : rootSearchCategories;
  const booksOnly = isAdpickDisabled();
  const availableCategories = booksOnly ? bookSearchCategories(categories) : categories;
  const selected = resolveSearchCategories(availableCategories, input.category, booksOnly);
  const products: ProductSummary[] = [];
  const categoryUnavailable = Boolean(input.category && !input.invalidKeyword && !input.invalidCategory && !hasCatalogCategories);
  if (input.invalidKeyword) notices.push(`검색어는 ${maxSearchLength}자 이하로 한 번만 입력해 주세요.`);
  if (input.invalidCategory || (input.category && hasCatalogCategories && !selected.length)) notices.push('등록된 카테고리를 선택해 주세요.');
  const valid = !input.invalidKeyword && !input.invalidCategory && (!input.category || selected.length > 0);
  const submittedEmptyForm = valid && typeof params.q === 'string' && !input.keyword && !input.category;
  const browse = !booksOnly && (params.browse === '1' || submittedEmptyForm);
  const submitted = Boolean(input.keyword || input.category || input.invalidKeyword || input.invalidCategory || browse);
  const hasSearchCriteria = valid && (!booksOnly || Boolean(input.keyword));
  const result = {
    input, categories: availableCategories, products, notices, submitted, valid, booksOnly, browse,
    hasSearchCriteria, categoryUnavailable, complete: !categoryUnavailable,
  };
  if (!submitted || !hasSearchCriteria || categoryUnavailable) return result;

  const filters = selected.length ? [...new Set(selected.flatMap((category) => leafIds(categories, category)))] : null;
  const books = yes24SearchCategories(categories, selected[0]);
  if (input.keyword && books.unmapped) notices.push('이 소분류는 예스24 분류 연결을 확인 중입니다. 도서 전체에서 검색할 수 있습니다.');
  const [adpick, yes24] = await Promise.allSettled([
    booksOnly ? [] : searchAdpick(input.keyword, filters),
    input.keyword && books.enabled ? searchYes24(input.keyword, books.mapping) : [],
  ]);
  if (adpick.status === 'fulfilled') products.push(...adpick.value);
  else notices.push('애드픽 상품을 불러오지 못했습니다.');
  if (yes24.status === 'fulfilled') products.push(...yes24.value);
  else notices.push('예스24 도서를 불러오지 못했습니다.');
  result.complete = adpick.status === 'fulfilled' && yes24.status === 'fulfilled';
  return result;
}
