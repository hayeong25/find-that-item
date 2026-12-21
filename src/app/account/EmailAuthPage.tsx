import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuth, getSession } from '../../server/auth';
import AuthForm from './AuthForm';
import { safeReturnPath } from './return-path';

export default async function EmailAuthPage({ mode, searchParams }: Pick<PageProps<'/login'>, 'searchParams'> & {
  mode: 'login' | 'signup';
}) {
  const returnTo = safeReturnPath((await searchParams).returnTo);
  if (await getSession()) redirect(returnTo);

  const isSignUp = mode === 'signup';
  const title = isSignUp ? '회원가입' : '로그인';
  const alternatePageHref = { pathname: isSignUp ? '/login' : '/signup', query: { returnTo } };

  return (
    <main id="main" className="page-shell account-page">
      <h1>{title}</h1>
      {getAuth() ? (
        <>
          <AuthForm mode={mode} returnTo={returnTo} />
          <Link href={alternatePageHref}>{isSignUp ? '로그인' : '회원가입'}</Link>
        </>
      ) : (
        <p>{isSignUp ? '현재 가입할 수 없습니다.' : '현재 로그인할 수 없습니다.'}</p>
      )}
    </main>
  );
}
