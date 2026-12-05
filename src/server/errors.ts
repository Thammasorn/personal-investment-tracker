/** Expected, user-facing failure. Anything else thrown inside an action is a bug (logged, generic message). */
export class AppError extends Error {
  constructor(
    public readonly code:
      | 'VALIDATION'
      | 'NOT_FOUND'
      | 'FORBIDDEN'
      | 'CONFLICT'
      | 'VERSION_CONFLICT'
      | 'UNAUTHENTICATED'
      | 'UNAVAILABLE'
      | 'TAX_RULE_VIOLATION',
    message: string,
    public readonly fieldErrors?: Record<string, string>,
    public readonly details?: unknown,
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export const notFound = (what = 'ไม่พบข้อมูล') => new AppError('NOT_FOUND', what)
export const invalid = (message: string, fieldErrors?: Record<string, string>) =>
  new AppError('VALIDATION', message, fieldErrors)
