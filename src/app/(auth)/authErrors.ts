import type { AuthMessages } from './messages'

/** Better Auth error → a plain Thai sentence (never the raw English `message`). */
export function authErrorText(m: AuthMessages, mode: 'login' | 'setup', status: number, code: string | undefined): string {
  if (status === 429 || code === 'TOO_MANY_REQUESTS') return m.errors.tooMany
  if (mode === 'login') return code === 'EMAIL_NOT_VERIFIED' ? m.errors.generic : m.wrongLogin
  switch (code) {
    case 'PASSWORD_TOO_SHORT':
      return m.passwordTooShort
    case 'PASSWORD_TOO_LONG':
      return m.errors.passwordTooLong
    case 'INVALID_EMAIL':
      return m.errors.invalidEmail
    case 'USER_ALREADY_EXISTS':
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return m.errors.exists
    default:
      // the server refuses a second account with 403 (single owner)
      return status === 403 ? m.errors.ownerExists : m.setupFailed
  }
}
