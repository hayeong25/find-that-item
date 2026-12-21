'use client';

import { useState, useTransition, type FormEvent } from 'react';
import { createAuthClient } from 'better-auth/react';
import { authInputLimits } from './auth-input';

const authClient = createAuthClient();
const fields = [
  ['name', '이름'],
  ['email', '이메일'],
  ['password', '비밀번호'],
] as const;
const authServiceError = '회원 서비스에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.';

function getAuthErrorMessage(status: number, code: string | undefined, isSignUp: boolean) {
  if (status === 429) return '요청 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.';
  if (status >= 500) return authServiceError;
  if (code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') return '이미 가입된 이메일입니다.';
  return isSignUp ? '이름, 이메일과 비밀번호를 확인해 주세요.' : '이메일 또는 비밀번호를 확인해 주세요.';
}

function useAuthRequest(returnTo: string, fallback: string) {
  const [isSubmitting, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState('');

  function submit(request: () => Promise<string | undefined>) {
    setErrorMessage('');
    startTransition(async () => {
      try {
        const message = await request();
        if (message) setErrorMessage(message);
        else window.location.assign(returnTo);
      } catch {
        setErrorMessage(fallback);
      }
    });
  }
  return { submit, errorMessage, isSubmitting };
}

export function SignOutButton() {
  const failure = '로그아웃에 실패했습니다.';
  const { submit, errorMessage, isSubmitting } = useAuthRequest('/', failure);
  return (
    <>
      <button type="button" disabled={isSubmitting} onClick={() => submit(async () =>
        (await authClient.signOut()).error ? failure : undefined
      )}>로그아웃</button>
      {errorMessage && <span role="alert">{errorMessage}</span>}
    </>
  );
}

export default function AuthForm({ mode, returnTo }: { mode: 'login' | 'signup'; returnTo: string }) {
  const { submit, errorMessage, isSubmitting } = useAuthRequest(returnTo, authServiceError);
  const isSignUp = mode === 'signup';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const credentials = {
      email: String(fields.get('email') ?? '').trim(),
      password: String(fields.get('password') ?? ''),
    };
    return submit(async () => {
      const { error } = isSignUp
        ? await authClient.signUp.email({ ...credentials, name: String(fields.get('name') ?? '').trim() })
        : await authClient.signIn.email(credentials);
      return error ? getAuthErrorMessage(error.status, error.code, isSignUp) : undefined;
    });
  }
  return (
    <form method="post" onSubmit={handleSubmit} className="account-form">
      {fields.slice(isSignUp ? 0 : 1).map(([name, label]) => (
        <label key={name}>
          {label}
          <input
            name={name}
            type={name === 'name' ? undefined : name}
            autoComplete={name === 'password' ? (isSignUp ? 'new-password' : 'current-password') : name}
            minLength={name === 'password' && isSignUp ? 8 : undefined}
            maxLength={authInputLimits[name]}
            required
          />
        </label>
      ))}
      {errorMessage && <p role="alert">{errorMessage}</p>}
      <button type="submit" disabled={isSubmitting}>{isSignUp ? '가입하기' : '로그인'}</button>
    </form>
  );
}
