export type AuthResult =
  | { kind: 'authenticated' }
  | { kind: 'confirmation-required'; email: string }
  | { kind: 'error'; message: string };
export function signupResult(data: { user?: { email?: string | null } | null; session?: unknown } | null,
  error?: { message: string } | null): AuthResult;
export function profileResult(result: { data?: { role?: unknown } | null; error?: { message: string } | null }):
  { role: 'admin' | 'customer' | null; error: string | null };
export function safeReturnUrl(value: string | null | undefined): string;
