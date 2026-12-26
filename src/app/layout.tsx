import type { Metadata } from 'next';
import type { ReactNode } from 'react';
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
        {children}
        <footer className="site-footer">
          <div className="shell footer-inner">딱찾템 | 국내 온라인 상품 및 도서 검색 서비스</div>
        </footer>
      </body>
    </html>
  );
}
