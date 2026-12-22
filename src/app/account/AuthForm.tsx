'use client';

import { useState, useTransition, type FormEvent } from 'react';
import { createAuthClient } from 'better-auth/react';
import { authInputLimits } from './auth-input';

const authClient = createAuthClient();
const fields = [
  ['name', '이름', '김서연'],
  ['email', '이메일', 'name@example.com'],
  ['password', '비밀번호', ''],
] as const;
const authServiceError = '회원 서비스에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.';

type AuthError = { message: string; field?: 'email' | 'password' };

function getAuthError(status: number, code: string | undefined, isSignUp: boolean): AuthError {
  if (status === 429) return { message: '요청 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.' };
  if (status >= 500) return { message: authServiceError };
  if (isSignUp && (code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' || code === 'USER_ALREADY_EXISTS')) {
    return { field: 'email', message: '이미 사용 중인 이메일입니다. 다른 이메일을 입력하거나 로그인해 주세요.' };
  }
  if (!isSignUp && (code === 'INVALID_EMAIL_OR_PASSWORD' || status === 401)) {
    return { field: 'password', message: '비밀번호를 다시 확인해 주세요.' };
  }
  return { message: isSignUp ? '이름, 이메일, 비밀번호를 확인해 주세요.' : '이메일과 비밀번호를 확인해 주세요.' };
}

function useAuthRequest(returnTo: string, fallback: string) {
  const [isSubmitting, startTransition] = useTransition();
  const [error, setError] = useState<AuthError>();

  function submit(request: () => Promise<AuthError | undefined>) {
    setError(undefined);
    startTransition(async () => {
      try {
        const responseError = await request();
        if (responseError) setError(responseError);
        else window.location.assign(returnTo);
      } catch {
        setError({ message: fallback });
      }
    });
  }
  return { submit, error, isSubmitting };
}

export function SignOutButton() {
  const failure = '로그아웃에 실패했습니다.';
  const { submit, error, isSubmitting } = useAuthRequest('/', failure);
  return (
    <>
      <button type="button" className="button button-small" disabled={isSubmitting} onClick={() => submit(async () =>
        (await authClient.signOut()).error ? { message: failure } : undefined
      )}>로그아웃</button>
      {error && <span role="alert">{error.message}</span>}
    </>
  );
}

export default function AuthForm({ mode, returnTo, available }: { mode: 'login' | 'signup'; returnTo: string; available: boolean }) {
  const { submit, error, isSubmitting } = useAuthRequest(returnTo, authServiceError);
  const isSignUp = mode === 'signup';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!available || isSubmitting) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const credentials = {
      email: String(fields.get('email') ?? '').trim(),
      password: String(fields.get('password') ?? ''),
    };
    return submit(async () => {
      const { error } = isSignUp
        ? await authClient.signUp.email({ ...credentials, name: String(fields.get('name') ?? '').trim() })
        : await authClient.signIn.email(credentials);
      if (!error) return;
      const authError = getAuthError(error.status, error.code, isSignUp);
      if (authError.field === 'email') {
        const password = form.elements.namedItem('password');
        if (password instanceof HTMLInputElement && password.value === credentials.password) password.value = '';
      }
      return authError;
    });
  }
  return (
    <form method="post" onSubmit={handleSubmit} className="account-form">
      {fields.slice(isSignUp ? 0 : 1).map(([name, label, placeholder]) => {
        const fieldError = error?.field === name ? error.message : undefined;
        return (
          <div className="auth-field" key={name}>
            <label htmlFor={`auth-${name}`}>{label}</label>
            <input id={`auth-${name}`} name={name} type={name === 'name' ? 'text' : name}
              placeholder={name === 'password' ? (isSignUp ? '8자 이상 입력해 주세요' : '비밀번호를 입력해 주세요') : placeholder}
              autoComplete={name === 'password' ? (isSignUp ? 'new-password' : 'current-password') : name}
              minLength={name === 'password' && isSignUp ? 8 : undefined} maxLength={authInputLimits[name]}
              aria-invalid={fieldError ? true : undefined} aria-describedby={fieldError ? 'auth-error' : undefined} required />
            {fieldError && <p id="auth-error" className="form-error" role="alert">{fieldError}</p>}
          </div>
        );
      })}
      {error && !error.field && <p className="form-error" role="alert">{error.message}</p>}
      <button className="button button-primary" type="submit" disabled={isSubmitting || !available}>
        {isSignUp ? '가입하기' : error?.field === 'password' ? '다시 로그인' : '로그인'}
      </button>
      {!available && <p className="form-error" role="status">{isSignUp ? '현재 가입할 수 없습니다.' : '현재 로그인할 수 없습니다.'}</p>}
    </form>
  );
}
