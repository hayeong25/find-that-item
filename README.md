# 국내 상품 검색 서비스

[https://find-that-item.vercel.app](https://find-that-item.vercel.app)

Open API로 제공 받은 상품 정보만 표시하는 국내 온라인 상품 검색 웹 사이트

비로그인 사용자도 카테고리와 검색어로 상품을 찾고 판매처 상세 페이지로 이동 가능

로그인한 회원은 마음에 드는 상품을 관심 상품으로 찜하고, 내 관심 상품 목록에서 조회하거나 해제 가능

## 상품 Open API

| 제공처 | API |
| --- | --- |
| 애드픽 | 추천 상품 `GET /apis/sdk_shopping.php` |
| 애드픽 | 핫딜 상품 `GET /apis/sdk_shopping_hotdeal.php` |
| 예스24 | 도서 검색 `GET /v1/goods/itemList` |

## 기술 스택

| 구분 | 기술 | 버전 | 용도 |
| --- | --- | --- | --- |
| 개발 언어 | TypeScript | `7.0.2` | 웹 화면 및 서버 API 개발 |
| 화면 구성 | React, React DOM | `19.3.1` | 화면 컴포넌트 구성과 브라우저 렌더링 |
| 웹 프레임워크 | Next.js App Router | `16.5.1` | 화면 구성과 렌더링 |
| 서버 API | Next.js Route Handler | `16.5.1` | 상품 조회와 회원 인증 요청 처리 |
| 실행 환경 | Node.js | `26.15.0` | 개발 서버·빌드 도구 실행 |
| 패키지 관리 | pnpm | `12.29.0` | 의존성 설치와 공통 잠금 파일 관리 |
| 빌드 | Next.js 기본 빌드 | — | `next build`로 프로덕션 빌드 |
| 데이터베이스 | PostgreSQL | `18.7` | 상품 정보 저장 및 갱신, 회원 계정 및 세션 저장 |
| DB 드라이버 | node-postgres (`pg`) | `8.23.1` | 서버의 PostgreSQL 연결 |
| 회원 인증 | Better Auth | `1.7.30` | 이메일·비밀번호 인증과 세션 관리 |
| 배포·호스팅 | Vercel | — | Next.js 웹 앱 배포와 서버 API 실행 |

## 스크린샷

### 홈

![딱찾템 홈 화면](https://github.com/user-attachments/assets/3f68f177-6181-4812-a06a-f58f6a2484b2)

### 상품 검색 결과

![딱찾템 상품 검색 결과 화면](https://github.com/user-attachments/assets/c4503898-4ef5-43f2-b4a5-6b199199e07e)

### 검색 결과 없음

![딱찾템 검색 결과 없음 화면](https://github.com/user-attachments/assets/01397e72-fa98-468c-87d9-8d0f02b7a05d)

### 로그인

![딱찾템 로그인 화면](https://github.com/user-attachments/assets/5fce9a59-3de6-4fae-b6e0-77b5bbfd6e3d)

### 회원 가입

![딱찾템 회원 가입 화면](https://github.com/user-attachments/assets/39a51683-2202-4530-9ae1-a516f03ad778)

### 내 관심 상품

![딱찾템 내 관심 상품 화면](https://github.com/user-attachments/assets/124f4604-d346-4f7a-9be2-65e20ac55ea2)

### 내 관심 상품 없음

![딱찾템 내 관심 상품 없음 화면](https://github.com/user-attachments/assets/42c947ce-9c20-4195-b405-c69f46c81956)