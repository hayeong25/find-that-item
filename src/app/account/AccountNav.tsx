import Link from 'next/link';
import { getSession } from '../../server/auth';
import { SignOutButton } from './AuthForm';
import Icon from '../Icon';
import { formatDisplayText } from '../display-text';
import { loginHref } from './return-path';

export default async function AccountNav({ returnTo = '/' }: { returnTo?: string }) {
  const session = await getSession();
  const onFavorites = returnTo.split('?')[0] === '/account/favorites';
  const accountName = session ? `${formatDisplayText(session.user.name)}님` : '';

  return (
    <nav aria-label="회원 메뉴" className="account-nav">
      <Link href={session ? '/account/favorites' : loginHref('/account/favorites', returnTo)}
        prefetch={false} className="nav-favorites" aria-current={onFavorites ? 'page' : undefined}>
        <Icon name="heart" />내 관심 상품
      </Link>
      {session ? (
        <>
          <span className="account-name" title={accountName}>{accountName}</span>
          <SignOutButton />
        </>
      ) : (
        <>
          <Link href={loginHref(returnTo)} className="button button-small">로그인</Link>
          <Link href={{ pathname: '/signup', query: { returnTo } }} className="button button-primary button-small">회원 가입</Link>
        </>
      )}
    </nav>
  );
}
