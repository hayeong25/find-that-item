import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { headers } from 'next/headers';
import { cache } from 'react';
import { authInputLimits, validAuthInput } from '../app/account/auth-input';
import { getPool } from './db';
import { authOrigin, isPostgresUrl } from './validation';

function createAuth(baseURL: URL, secret: string) {
  return betterAuth({
    database: getPool(),
    baseURL: baseURL.origin,
    trustedOrigins: [baseURL.origin],
    secret,
    emailAndPassword: { enabled: true, maxPasswordLength: authInputLimits.password },
    session: { expiresIn: 60 * 60 * 24 * 7, disableSessionRefresh: true },
    hooks: {
      before: createAuthMiddleware(async ({ path, body }) => {
        if (!validAuthInput(path, body)) {
          throw new APIError('BAD_REQUEST', { message: '이름, 이메일과 비밀번호를 확인해 주세요.' });
        }
      }),
    },
    advanced: {
      useSecureCookies: baseURL.protocol === 'https:',
      ipAddress: { ipAddressHeaders: process.env.VERCEL === '1' ? ['x-vercel-forwarded-for'] : [] },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      customRules: {
        '/sign-in/email': { window: 60, max: 5 },
        '/sign-up/email': { window: 60, max: 5 },
      },
    },
    logger: { disabled: true },
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
  if (auth) return auth;

  const { DATABASE_URL, BETTER_AUTH_URL, BETTER_AUTH_SECRET, VERCEL_ENV, VERCEL_URL } = process.env;
  const previewURL = VERCEL_ENV === 'preview' && VERCEL_URL ? `https://${VERCEL_URL}` : undefined;
  const baseURL = authOrigin(BETTER_AUTH_URL ?? previewURL ?? '', VERCEL_ENV !== 'production');
  if (!baseURL || !BETTER_AUTH_SECRET || BETTER_AUTH_SECRET.trim().length < 32 || !isPostgresUrl(DATABASE_URL)) return null;

  auth = createAuth(baseURL, BETTER_AUTH_SECRET);
  return auth;
}

export const getSession = cache(async () => {
  try {
    return (await getAuth()?.api.getSession({ headers: await headers() })) ?? null;
  } catch {
    console.error('회원 세션을 확인할 수 없습니다.');
    return null;
  }
});
