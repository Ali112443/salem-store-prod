export function signupResult(data, error = null) {
  if (error) return { kind: 'error', message: error.message };
  if (data?.session) return { kind: 'authenticated' };
  if (data?.user) return { kind: 'confirmation-required', email: data.user.email ?? '' };
  return { kind: 'error', message: 'Account creation did not return a user or session. Please try again.' };
}

export function profileResult(result) {
  if (result.error) return { role: null, error: result.error.message };
  if (result.data?.role === 'admin' || result.data?.role === 'customer') {
    return { role: result.data.role, error: null };
  }
  return { role: null, error: 'Your account profile could not be loaded. Please try signing in again.' };
}

export function safeReturnUrl(value) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) return '/';
  const trimmed = value.trim();
  if (!trimmed) return '/';
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) return '/';
  if (/^\/%2f|^\/%5c/i.test(trimmed)) return '/';
  try {
    const parsed = new URL(trimmed, 'https://local.invalid');
    if (parsed.origin !== 'https://local.invalid') return '/';
    if (['/sign-in', '/sign-up', '/forgot-password', '/reset-password'].includes(parsed.pathname)) {
      return '/';
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/';
  }
}
