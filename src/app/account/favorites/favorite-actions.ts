'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getSession } from '../../../server/auth';
import { addFavorite, removeFavorite } from '../../../server/favorites';
import { isCatalogId } from '../../../server/validation';
import { loginHref, safeReturnPath } from '../return-path';

const maxFavoriteReferenceLength = 512;

function isValidFavoriteReferencePart(value: FormDataEntryValue | null): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxFavoriteReferenceLength;
}

export async function updateFavoriteAction(mode: 'add' | 'remove', _previousError: string, formData: FormData) {
  const returnTo = safeReturnPath(formData.get('returnTo'));
  const session = await getSession();
  if (!session) redirect(loginHref(returnTo));
  const userId = session.user.id;

  try {
    if (mode === 'remove') {
      const id = formData.get('favoriteId');
      if (!isCatalogId(id)) return '해제할 관심 상품을 확인할 수 없습니다.';
      await removeFavorite(userId, id);
    } else {
      const provider = formData.get('provider');
      const scope = formData.get('scope');
      const key = formData.get('key');
      if (
        (provider !== 'adpick' && provider !== 'yes24') ||
        !isValidFavoriteReferencePart(scope) ||
        !isValidFavoriteReferencePart(key)
      ) {
        return '찜할 상품을 확인할 수 없습니다.';
      }
      if (!await addFavorite(userId, { provider, scope, key })) return '현재 찜할 수 없는 상품입니다.';
    }
  } catch {
    return mode === 'remove'
      ? '관심 상품을 해제할 수 없습니다. 잠시 후 다시 시도해 주세요.'
      : '관심 상품을 저장할 수 없습니다. 잠시 후 다시 시도해 주세요.';
  }
  for (const path of ['/account/favorites', '/', '/search']) revalidatePath(path);
  redirect(returnTo);
}
