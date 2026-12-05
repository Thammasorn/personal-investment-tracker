// NOTE-02 / BR-N1 / BR-N2: content validation, sanitising, text extraction and templates.
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '@/domain/markdown'
import { isBlankContent } from '../blank'
import {
  collectMentionIds,
  excerptOf,
  extractContentText,
  remapSubpageIds,
  snippetAround,
  stripBlockIds,
} from '../content-text'
import {
  PAGE_CONTENT_MAX_BYTES,
  PAGE_MAX_BLOCKS,
  precheckContent,
  sanitizeContent,
  validateContent,
  type BlockInput,
} from '../page-content'
import { NOTE_TYPE_META, TEMPLATE_KEYS, templateContent } from '../templates'
import { DEFAULT_UPLOAD_LIMITS, fileExtension, formatBytes, precheckFile } from '../upload-rules'

const FILE = '/api/files/0b9c2f4e-1a2b-4c3d-8e9f-001122334455'
const UUID = '0b9c2f4e-1a2b-4c3d-8e9f-0011223344aa'
const t = (text: string, styles: Record<string, boolean> = {}) => ({ type: 'text', text, styles })

describe('validateContent', () => {
  it('BR-N1: accepts full and partial BlockNote blocks and strips unknown keys', () => {
    const r = validateContent([
      { id: 'a', type: 'heading', props: { level: 2 }, content: [t('หัวข้อ')], children: [], junk: 1 },
      { type: 'paragraph', content: 'ข้อความ' },
      { type: 'table', content: { type: 'tableContent', columnWidths: [null, 120], rows: [{ cells: ['a', [t('b')]] }] } },
      { type: 'image', props: { url: FILE, name: 'x.png', previewWidth: 320 } },
      { type: 'subpage', props: { pageId: UUID } },
      { type: 'paragraph', content: [{ type: 'mention', props: { kind: 'instrument', id: UUID } }] },
    ])
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.content[0]).not.toHaveProperty('junk')
  })

  it('BR-N2: rejects more than 5,000 blocks, more than 2 MB and absurd nesting', () => {
    const many = Array.from({ length: PAGE_MAX_BLOCKS + 1 }, () => ({ type: 'paragraph' }))
    expect(validateContent(many)).toEqual({ ok: false, issue: 'tooManyBlocks' })
    const big = [{ type: 'paragraph', content: 'ก'.repeat(PAGE_CONTENT_MAX_BYTES / 2) }]
    expect(validateContent(big)).toEqual({ ok: false, issue: 'tooLarge' })
    let deep: Record<string, unknown> = { type: 'paragraph' }
    for (let i = 0; i < 100_000; i++) deep = { type: 'paragraph', children: [deep] }
    expect(validateContent([deep])).toEqual({ ok: false, issue: 'tooDeep' })
    expect(validateContent('nope')).toEqual({ ok: false, issue: 'notArray' })
    const cyclic: Record<string, unknown> = { type: 'paragraph' }
    cyclic.props = cyclic
    expect(precheckContent([cyclic])).toEqual({ ok: false, reason: 'tooDeep' })
  })

  it('NOTE-02: rejects unknown block types, unsafe links and bad props', () => {
    const bad: unknown[][] = [
      [{ type: 'database', props: {} }],
      [{ type: 'paragraph', content: [{ type: 'link', href: 'javascript:alert(1)', content: 'x' }] }],
      [{ type: 'heading', props: { level: 5 } }],
      [{ type: 'subpage', props: { pageId: 'not-a-uuid' } }],
      [{ type: 'file', props: { size: -1 } }],
      [{ type: 'image', props: { url: 5 } }],
      [{ type: 'table', content: 'x' }],
      [{ type: 'paragraph', content: { type: 'tableContent', rows: [] } }],
      [{ type: 'codeBlock', content: [{ type: 'link', href: 'https://a.b', content: 'x' }] }],
      [{ type: 'paragraph', content: [{ type: 'mention', props: { kind: 'user', id: 'u1' } }] }],
    ]
    for (const doc of bad) expect(validateContent(doc), JSON.stringify(doc)).toEqual({ ok: false, issue: 'invalid' })
  })

  it('BR-N2: external images / files become links (no hot-linking); uploaded ones stay', () => {
    const doc: BlockInput[] = [
      { id: 'k', type: 'image', props: { url: 'https://evil.example/x.png', name: '' }, children: [{ type: 'paragraph' }] },
      { type: 'file', props: { url: 'data:text/plain;base64,AAAA', name: 'a.txt' } },
      { type: 'image', props: { url: FILE, name: 'ok.png' } },
      { type: 'image', props: { url: '' } },
    ]
    const out = sanitizeContent(doc)
    expect(out[0]).toEqual({
      id: 'k',
      type: 'paragraph',
      content: [{ type: 'link', href: 'https://evil.example/x.png', content: 'รูปภาพ (ลิงก์ภายนอก)' }],
      children: [{ type: 'paragraph' }],
    })
    expect(out[1]).toEqual({ type: 'paragraph', content: 'a.txt' })
    expect(out[2]).toEqual(doc[2])
    expect(out[3]).toEqual(doc[3])
    expect(out[2]).not.toBe(doc[2]) // deep copy
  })
})

describe('extractContentText', () => {
  const doc = [
    { type: 'heading', content: [t('ตัว'), t('หนา', { bold: true })] },
    {
      type: 'paragraph',
      content: [
        'ดู ',
        { type: 'link', href: 'https://a.b', content: [t('ลิงก์')] },
        { type: 'mention', props: { kind: 'instrument', id: 'i1' } },
        { type: 'mention', props: { kind: 'page', id: 'p1' } },
        { type: 'custom', content: [t(' พิเศษ')] },
        null,
      ],
      children: [{ type: 'bulletListItem', content: 'ลูก​' }],
    },
    { type: 'table', content: { type: 'tableContent', rows: [{ cells: ['เซลล์', { type: 'tableCell', content: [t('สอง')] }] }, 'x'] } },
    { type: 'image', props: { url: FILE, name: 'chart.png', caption: 'กราฟ' } },
    { type: 'subpage', props: { pageId: 'p2' } },
    'junk',
  ]

  it('NOTE-10: joins styled runs without spaces (Thai), indexes file names and resolved instrument mentions', () => {
    const text = extractContentText(doc, { instrumentSymbol: (id) => (id === 'i1' ? 'NVDA' : undefined) })
    expect(text).toBe('ตัวหนา ดู ลิงก์@NVDA พิเศษ ลูก เซลล์ สอง chart.png กราฟ')
    expect(extractContentText(doc)).not.toContain('@')
    expect(extractContentText('x')).toBe('')
    expect(extractContentText(doc, { maxLength: 5 })).toBe('ตัวหน')
  })

  it('collects mention ids and sub-page ids', () => {
    const ids = collectMentionIds(doc)
    expect([...ids.instruments]).toEqual(['i1'])
    expect([...ids.pages].sort()).toEqual(['p1', 'p2'])
    expect(collectMentionIds(null).pages.size).toBe(0)
  })

  it('excerptOf / snippetAround', () => {
    expect(excerptOf('สั้น ๆ')).toBe('สั้น ๆ')
    const long = 'คำ '.repeat(100)
    expect(excerptOf(long, 20).endsWith('…')).toBe(true)
    expect(excerptOf(long, 20).length).toBeLessThanOrEqual(21)
    expect(excerptOf('ก'.repeat(50), 10)).toBe(`${'ก'.repeat(10)}…`)
    const body = `${'ก'.repeat(200)} Data Center โตแรง ${'ข'.repeat(200)}`
    const snip = snippetAround(body, 'data center', 10)
    expect(snip).toContain('Data Center')
    expect(snip.startsWith('…') && snip.endsWith('…')).toBe(true)
    expect(snippetAround(body, 'ไม่มี')).toBe('')
    expect(snippetAround(body, '  ')).toBe('')
  })

  it('NOTE-01: remapSubpageIds / stripBlockIds copy without mutating', () => {
    const src = [{ id: 'b1', type: 'subpage', props: { pageId: 'old' }, children: [{ id: 'b2', type: 'subpage', props: { pageId: 'keep' } }] }]
    const out = remapSubpageIds(src, new Map([['old', 'new']])) as typeof src
    expect(out[0]!.props.pageId).toBe('new')
    expect(out[0]!.children[0]!.props.pageId).toBe('keep')
    expect(src[0]!.props.pageId).toBe('old')
    expect(JSON.stringify(stripBlockIds(src))).not.toContain('"id"')
    expect(src[0]!.id).toBe('b1')
    expect(remapSubpageIds(null, new Map())).toEqual([])
    expect(stripBlockIds(undefined)).toEqual([])
  })
})

describe('templates', () => {
  it('NOTE-04: every template is valid content with the Thai section headings', () => {
    for (const key of TEMPLATE_KEYS) {
      const r = validateContent(templateContent(key))
      expect(r.ok, key).toBe(true)
      expect(NOTE_TYPE_META[key].icon).toBeTruthy()
    }
    const headings = (key: string) =>
      templateContent(key)
        .filter((b) => b.type === 'heading')
        .map((b) => b.content)
    expect(headings('IDEA')).toEqual(['สมมติฐาน', 'ทำไมตอนนี้', 'ตัวเลขสำคัญ', 'ความเสี่ยง', 'แผนเข้า–ออก'])
    expect(headings('thesis')).toEqual(['เหตุผลที่ถือ', 'ตัวชี้วัดที่ต้องตาม', 'เงื่อนไขที่จะขาย', 'บันทึกการทบทวน'])
    expect(headings('JOURNAL')).toEqual(['ตัดสินใจอะไร', 'เหตุผล', 'อารมณ์ตอนนั้น', 'จะวัดผลเมื่อไร'])
    expect(templateContent('GENERAL')).toEqual([])
    expect(templateContent(undefined)).toEqual([])
    expect(renderMarkdown(templateContent('IDEA'))).toContain('## สมมติฐาน')
  })

  it('isBlankContent: empty documents and empty paragraphs only', () => {
    expect(isBlankContent([])).toBe(true)
    expect(isBlankContent([{ type: 'paragraph', content: [] }, { type: 'paragraph', content: '' }])).toBe(true)
    expect(isBlankContent([{ type: 'paragraph', content: [t('')] }])).toBe(true)
    expect(isBlankContent([{ type: 'paragraph', content: 'x' }])).toBe(false)
    expect(isBlankContent([{ type: 'heading' }])).toBe(false)
    expect(isBlankContent([{ type: 'paragraph', children: [{ type: 'paragraph' }] }])).toBe(false)
    expect(isBlankContent([{ type: 'paragraph', content: [{ type: 'mention' }] }])).toBe(false)
    expect(isBlankContent(null)).toBe(false)
  })
})

describe('upload rules', () => {
  it('BR-N2: images are png / jpeg / gif / webp only; ≤ 20 MB per file', () => {
    const L = DEFAULT_UPLOAD_LIMITS
    expect(L.attachmentBytes).toBe(20 * 1024 * 1024)
    expect(precheckFile({ name: 'a.png', type: 'image/png', size: 10 }, L)).toEqual({ kind: 'IMAGE' })
    expect(precheckFile({ name: 'a.svg', type: 'image/svg+xml', size: 10 }, L)).toEqual({ kind: 'ATTACHMENT' })
    expect(precheckFile({ name: 'a.bmp', type: 'image/bmp', size: 10 }, L)).toEqual({ error: 'typeNotAllowed' })
    expect(precheckFile({ name: 'a.pdf', type: 'application/pdf', size: L.attachmentBytes + 1 }, L)).toEqual({ error: 'tooLargeFile' })
    expect(precheckFile({ name: 'a.jpg', type: 'image/jpeg', size: L.imageBytes + 1 }, L)).toEqual({ error: 'tooLargeImage' })
    expect(fileExtension('งบ.Q3.PDF')).toBe('pdf')
    expect(fileExtension('noext')).toBe('')
    expect([formatBytes(0), formatBytes(512), formatBytes(2048), formatBytes(5 * 1024 * 1024)]).toEqual(['', '512 B', '2.0 KB', '5.0 MB'])
  })
})
