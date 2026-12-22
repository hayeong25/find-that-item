import Link from 'next/link';
import AccountNav from './account/AccountNav';
import Icon from './Icon';

export default function SiteHeader({ returnTo, authBack }: { returnTo?: string; authBack?: string }) {
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Link href="/" className="brand"><span className="brand-icon"><Icon name="brand" /></span>딱찾템</Link>
        {authBack !== undefined
          ? <Link href={authBack} className="auth-back"><Icon name="left" />검색 결과로 돌아가기</Link>
          : <AccountNav returnTo={returnTo} />}
      </div>
    </header>
  );
}
