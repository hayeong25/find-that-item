'use client';

import { useActionState } from 'react';
import type { ProductSummary } from '../../../products/product-summary';
import { updateFavoriteAction } from './favorite-actions';
import Icon from '../../Icon';
import { formatDisplayText } from '../../display-text';

type FavoriteFormProps = { returnTo: string; productName?: string } & (
  | { item: NonNullable<ProductSummary['favorite']>; favoriteId?: never }
  | { item?: never; favoriteId: string }
);

export default function FavoriteForm({ favoriteId, item, returnTo, productName }: FavoriteFormProps) {
  const favoriteAction = updateFavoriteAction.bind(null, favoriteId ? 'remove' : 'add');
  const [errorMessage, submitFavorite, isSubmitting] = useActionState(favoriteAction, '');
  const label = favoriteId ? '찜 해제' : '찜하기';

  return (
    <form action={submitFavorite} className="favorite-action">
      <input type="hidden" name="returnTo" value={returnTo} />
      {item && (['provider', 'scope', 'key'] as const).map((name) => (
        <input key={name} type="hidden" name={name} value={item[name]} />
      ))}
      {favoriteId && <input type="hidden" name="favoriteId" value={favoriteId} />}
      <button className="favorite-button" type="submit" disabled={isSubmitting} aria-pressed={Boolean(favoriteId)}
        aria-label={productName ? `${formatDisplayText(productName)} ${label}` : label}>
        <Icon name="heart" />
      </button>
      {errorMessage && <p role="alert">{errorMessage}</p>}
    </form>
  );
}
