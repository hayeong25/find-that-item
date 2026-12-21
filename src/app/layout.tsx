import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import AccountNav from './account/AccountNav';
import './globals.css';

export const metadata: Metadata = {
  title: '딱찾템(Find That Item) | 상품 검색',
  applicationName: 'Find That Item',
  description: '국내 온라인 상품 검색 서비스',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <a href="#main" className="skip-link">본문으로 건너뛰기</a>
        <header className="site-header">
          <div className="header-inner">
            <Link href="/" className="brand">딱찾템</Link>
            <AccountNav />
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
