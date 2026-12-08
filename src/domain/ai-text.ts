/**
 * AI-04 / AI-15: turns the long text fields of an AI report (rationale, thesis_check, risks, findings …)
 * into blocks a busy reader can scan — paragraphs and lists of short points, each with an optional
 * leading label ("ภาพใหญ่: …"). Pure, no IO.
 *
 * The prompts ask Claude for one point per line starting with "- ". Older reports wrote everything on
 * one line as "1) … 2) … 3) …", so a run of inline numbers is split into a list as well.
 */

export type ReadableItem = { label: string | null; text: string }
export type ReadableBlock = { type: 'paragraph'; text: string } | { type: 'list'; ordered: boolean; items: ReadableItem[] }

const BULLET = /^[-•*·▪◦–]\s+(\S.*)$/
const NUMBERED = /^(?:\(\d{1,2}\)|\d{1,2}[.)])\s+(\S.*)$/
const LABEL_MAX = 40

/** inline numbering styles: "1) a 2) b", "(1) a (2) b", "1. a 2. b 3. c" (dots need three to count — "1. … 2." is too easy to hit by accident) */
const INLINE_STYLES: { re: RegExp; min: number }[] = [
  { re: /(^|\s)(\d{1,2})\)\s+/g, min: 2 },
  { re: /(^|\s)\((\d{1,2})\)\s+/g, min: 2 },
  { re: /(^|\s)(\d{1,2})\.\s+/g, min: 3 },
]

const stripBold = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '$1')

/** "(อันดับ 3) " inside brackets is not a list number */
function insideBrackets(text: string): boolean {
  let depth = 0
  for (const ch of text) {
    if (ch === '(') depth++
    else if (ch === ')' && depth > 0) depth--
  }
  return depth > 0
}

/** One line written as "lead 1) a 2) b 3) c" → the lead and its points; null when the line has no such run. */
function splitInline(line: string): { lead: string; items: string[] } | null {
  for (const { re, min } of INLINE_STYLES) {
    const marks: { start: number; end: number }[] = []
    let expected = 1
    for (const m of line.matchAll(re)) {
      const start = m.index + m[1]!.length
      if (Number(m[2]) !== expected || insideBrackets(line.slice(0, start))) continue
      marks.push({ start, end: m.index + m[0].length })
      expected++
    }
    if (marks.length < min) continue
    const items = marks.map((mk, i) => line.slice(mk.end, marks[i + 1]?.start ?? line.length).trim()).filter(Boolean)
    if (items.length < min) continue
    return { lead: line.slice(0, marks[0]!.start).trim(), items }
  }
  return null
}

/** "ภาพใหญ่: เศรษฐกิจโตเร็ว" → label + text. Times (10:30) and URLs have no space after the colon, so they stay whole. */
export function splitLabel(raw: string): ReadableItem {
  const bold = /^\*\*(.+?)\*\*\s*[:：]?\s*(.*)$/s.exec(raw)
  if (bold) {
    const label = bold[1]!.replace(/[:：]\s*$/, '').trim()
    const rest = stripBold(bold[2]!).trim()
    return rest && label.length <= LABEL_MAX ? { label, text: rest } : { label: null, text: stripBold(raw).trim() }
  }
  const text = stripBold(raw).trim()
  const m = /^([^:：\n]+?)[:：]\s+(\S[\s\S]*)$/.exec(text)
  if (!m) return { label: null, text }
  const label = m[1]!.trim()
  if (label.length > LABEL_MAX || /^\d+$/.test(label) || insideBrackets(label)) return { label: null, text }
  return { label, text: m[2]!.trim() }
}

export function readableBlocks(input: string | null | undefined): ReadableBlock[] {
  const blocks: ReadableBlock[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length) blocks.push({ type: 'paragraph', text: para.join('\n') })
    para = []
  }
  const addItems = (ordered: boolean, texts: string[]) => {
    flush()
    const last = blocks[blocks.length - 1]
    const items = texts.map(splitLabel)
    if (last?.type === 'list' && last.ordered === ordered) last.items.push(...items)
    else blocks.push({ type: 'list', ordered, items })
  }

  for (const rawLine of (input ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim()
    if (!line) {
      flush()
      continue
    }
    const bullet = BULLET.exec(line)
    if (bullet) {
      addItems(false, [bullet[1]!])
      continue
    }
    const inline = splitInline(line)
    if (inline) {
      if (inline.lead) para.push(stripBold(inline.lead))
      addItems(true, inline.items)
      continue
    }
    const numbered = NUMBERED.exec(line)
    if (numbered) {
      addItems(true, [numbered[1]!])
      continue
    }
    para.push(stripBold(line))
  }
  flush()
  return blocks
}
