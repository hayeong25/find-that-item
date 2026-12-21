import Link from 'next/link';
import { getSession } from '../../server/auth';
import { SignOutButton } from './AuthForm';

export default async function AccountNav() {
  const session = await getSession();

  return (
    <nav aria-label="회원 메뉴" className="account-nav">
      {session ? (
        <>
          <span>{session.user.name}님</span>
          <Link href="/account/favorites" prefetch={false}>내 관심 상품</Link>
          <SignOutButton />
        </>
      ) : (
        <>
          <Link href="/login">로그인</Link>
          <Link href="/signup">회원가입</Link>
        </>
      )}
    </nav>
  );
}
