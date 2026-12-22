import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuth, getSession } from '../../server/auth';
import AuthForm from './AuthForm';
import { authBackPath, safeReturnPath } from './return-path';
import SiteHeader from '../SiteHeader';

export default async function EmailAuthPage({ mode, searchParams }: Pick<PageProps<'/login'>, 'searchParams'> & {
  mode: 'login' | 'signup';
}) {
  const params = await searchParams;
  const returnTo = safeReturnPath(params.returnTo);
  const backTo = authBackPath(params.backTo ?? returnTo);
  if (await getSession()) redirect(returnTo);

  const isSignUp = mode === 'signup';
  const title = isSignUp ? '회원 가입' : '로그인';
  const alternatePageHref = { pathname: isSignUp ? '/login' : '/signup', query: { returnTo, backTo } };

  return (
    <div className="auth-layout">
      <SiteHeader authBack={backTo} />
      <main id="main" className="auth-main">
        <section className="auth-card" aria-labelledby="auth-title">
          <h1 id="auth-title">{title}</h1>
          <AuthForm mode={mode} returnTo={returnTo} available={Boolean(getAuth())} />
          <div className="auth-alternate">
            <span>{isSignUp ? '이미 계정이 있으신가요?' : '아직 계정이 없으신가요?'}</span>
            <Link href={alternatePageHref}>{isSignUp ? '로그인으로 이동' : '회원 가입'}</Link>
          </div>
        </section>
      </main>
      <footer className="site-footer auth-footer">딱찾템 | 국내 온라인 상품 및 도서 검색 서비스</footer>
    </div>
  );
}
