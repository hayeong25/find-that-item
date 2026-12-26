export type FavoriteItem = {
  provider: 'adpick' | 'yes24';
  scope: string;
  key: string;
};

export type ProductSummary = {
  key: string;
  name: string;
  priceKrw: number | null;
  imageUrl: string | null;
  detailUrl: string;
  source: string;
  sellerName?: string;
  affiliate: boolean;
  discountPercent?: number;
  endsAt?: string;
  favorite?: FavoriteItem;
};

export function getSellerName(product: ProductSummary) {
  return product.sellerName ?? product.source;
}
