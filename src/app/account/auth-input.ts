export const authInputLimits = { name: 80, email: 254, password: 128 };

function isValidAuthText(value: unknown, maxLength: number): boolean {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength && !value.includes('\0');
}

export function validAuthInput(path: string, body: unknown): boolean {
  const isSignUp = path === '/sign-up/email';
  if (!isSignUp && path !== '/sign-in/email') return true;
  if (!body || typeof body !== 'object') return false;
  const input = body as Record<string, unknown>;

  return isValidAuthText(input.email, authInputLimits.email) &&
    typeof input.password === 'string' &&
    input.password.length > 0 &&
    input.password.length <= authInputLimits.password &&
    (!isSignUp || isValidAuthText(input.name, authInputLimits.name));
}
