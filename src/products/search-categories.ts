import type { Category } from '../server/products/repository.ts';

// Keep the display order from docs/상품 카테고리.md and the IDs from 002_seed_categories.sql.
export const rootSearchCategories: Category[] = [
  ['1', '가구'],
  ['22', '가전'],
  ['49', '건강관리'],
  ['61', '공구·DIY·원예'],
  ['73', '도서·문구'],
  ['86', '디지털·컴퓨터'],
  ['115', '반려동물'],
  ['133', '생활·주방'],
  ['157', '스포츠·아웃도어'],
  ['183', '식음료'],
  ['227', '신발·패션잡화'],
  ['243', '완구·취미'],
  ['264', '의류'],
  ['284', '자동차용품'],
  ['297', '출산·유아동'],
  ['316', '침구·인테리어'],
  ['330', '화장품·개인위생'],
].map(([id, name]) => ({ id, name, parent_id: null, level: 1 }));

const featuredCategories = [
  { value: 'books', label: '도서', names: ['도서'] },
  { value: 'electronics', label: '가전·디지털', names: ['가전', '디지털·컴퓨터'] },
  { value: 'home-living', label: '생활·주방', names: ['생활·주방'] },
  { value: 'fashion', label: '패션·잡화', names: ['의류', '신발·패션잡화'] },
  { value: 'stationery-hobby', label: '문구·취미', names: ['문구·사무용품', '완구·취미'] },
];

export function featuredSearchCategories(booksOnly: boolean) {
  return booksOnly ? featuredCategories.slice(0, 1) : featuredCategories;
}

export function isFeaturedSearchCategory(value: string) {
  return featuredCategories.some((category) => category.value === value);
}

export function resolveSearchCategories(categories: Category[], value: string, booksOnly: boolean) {
  const featured = featuredSearchCategories(booksOnly).find((category) => category.value === value);
  return featured
    ? categories.filter((category) => category.level < 3 && featured.names.includes(category.name))
    : categories.filter((category) => category.id === value);
}
