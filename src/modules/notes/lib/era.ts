/**
 * Calendar era of generated note titles. The app always writes years as ค.ศ. ("9 ธ.ค. 2026"); titles written
 * before that (or by Claude in Thai) may carry a Buddhist-era year after a Thai month ("9 ธ.ค. 2569").
 * `toCeTitle` rewrites only that pattern — a Thai month name followed by a 25xx year — and leaves everything
 * else (tickers, amounts, a bare "2569") alone. Pure and idempotent.
 */
const MONTHS = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
]
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const BE_AFTER_MONTH = new RegExp(`(${MONTHS.map(esc).join('|')})(\\s*)(?:พ\\.ศ\\.\\s*)?(25\\d{2})(?!\\d)`, 'g')

export function toCeTitle(title: string): string {
  return title.replace(BE_AFTER_MONTH, (_m, month: string, space: string, year: string) => `${month}${space || ' '}${Number(year) - 543}`)
}
