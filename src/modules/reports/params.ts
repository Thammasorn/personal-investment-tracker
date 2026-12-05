/** `?year=` parsing shared by the report pages. */
export function parseYear(raw: string | string[] | undefined, fallback: number): number {
  const v = Number(Array.isArray(raw) ? raw[0] : raw)
  return Number.isInteger(v) && v >= 2000 && v <= 2100 ? v : fallback
}
