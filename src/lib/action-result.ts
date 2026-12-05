export type ActionOk<T> = { ok: true; data: T }
export type ActionFail = {
  ok: false
  code: string
  error: string
  fieldErrors?: Record<string, string>
  details?: unknown
}
export type ActionResult<T> = ActionOk<T> | ActionFail
