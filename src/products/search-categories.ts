import type { Category } from '../server/products/repository.ts';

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
