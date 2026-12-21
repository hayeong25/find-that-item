import { getAuth } from '../../../../server/auth';

const allowedAuthRequests = new Set([
  'POST /api/auth/sign-up/email',
  'POST /api/auth/sign-in/email',
  'POST /api/auth/sign-out',
  'GET /api/auth/get-session',
]);
const noStoreHeaders = { 'Cache-Control': 'no-store' };

async function handleAuthRequest(request: Request) {
  const { pathname } = new URL(request.url);
  if (!allowedAuthRequests.has(`${request.method} ${pathname}`)) {
    return new Response(null, { status: 404, headers: noStoreHeaders });
  }

  try {
    const auth = getAuth();
    if (!auth) {
      return Response.json({ message: '회원 서비스가 설정되지 않았습니다.' }, { status: 503, headers: noStoreHeaders });
    }
    const response = await auth.handler(request);
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    const responseOptions = { status: response.status, headers };

    if (!response.ok || !headers.get('Content-Type')?.includes('application/json')) {
      return new Response(response.body, responseOptions);
    }

    const authData = await response.json();
    delete authData?.token;
    delete authData?.session?.token;
    headers.delete('Content-Length');
    return Response.json(authData, responseOptions);
  } catch {
    console.error('회원 요청을 처리할 수 없습니다.');
    return Response.json({ message: '회원 요청을 처리할 수 없습니다.' }, { status: 503, headers: noStoreHeaders });
  }
}

export { handleAuthRequest as GET, handleAuthRequest as POST };
