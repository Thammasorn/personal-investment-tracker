import { describe, expect, it } from 'vitest'
import { authErrorText } from '../authErrors'
import { authMessages } from '../messages'

const m = authMessages.th

describe('authErrorText', () => {
  it('ACC-01: Better Auth codes become plain Thai — never the raw English message', () => {
    expect(authErrorText(m, 'setup', 400, 'PASSWORD_TOO_SHORT')).toBe(m.passwordTooShort)
    expect(authErrorText(m, 'setup', 422, 'USER_ALREADY_EXISTS')).toBe(m.errors.exists)
    expect(authErrorText(m, 'setup', 400, 'INVALID_EMAIL')).toBe(m.errors.invalidEmail)
    expect(authErrorText(m, 'setup', 403, undefined)).toBe(m.errors.ownerExists)
    expect(authErrorText(m, 'setup', 500, 'SOMETHING_NEW')).toBe(m.setupFailed)
  })

  it('ACC-01: sign-in never says which of email / password was wrong; rate limits are explained', () => {
    expect(authErrorText(m, 'login', 401, 'INVALID_EMAIL_OR_PASSWORD')).toBe(m.wrongLogin)
    expect(authErrorText(m, 'login', 429, undefined)).toBe(m.errors.tooMany)
  })
})
