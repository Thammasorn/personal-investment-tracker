// NOTE-09 / NOTE-13 / AI-11: BlockNote JSON ↔ Markdown — rendering, parsing, escaping and round trips
// (render → parse → render is a fixed point).
import { describe, expect, it } from 'vitest'
import {
  FILE_URL_RE,
  isSafeHref,
  parseInline,
  parseMarkdown,
  renderInline,
  renderMarkdown,
  splitTitle,
  type NoteBlock,
  type RenderContext,
} from '../markdown'

const ctx: RenderContext = { mentionLabel: (kind, id) => `${kind}-${id}` }
const FILE = '/api/files/0b9c2f4e-1a2b-4c3d-8e9f-001122334455'

const para = (content: unknown): NoteBlock => ({ type: 'paragraph', content })
const t = (text: string, styles: Record<string, boolean> = {}) => ({ type: 'text', text, styles })
const roundTrip = (d: NoteBlock[]): NoteBlock[] => parseMarkdown(renderMarkdown(d, ctx))

const DOC: NoteBlock[] = [
  { type: 'heading', props: { level: 1 }, content: [t('ตัว'), t('หนา', { bold: true }), t('และปกติ')] },
  {
    type: 'paragraph',
    content: [
      t('อ่าน '),
      { type: 'link', href: 'https://example.com/spec', content: [t('สเปก', { italic: true })] },
      t(' ของ '),
      { type: 'mention', props: { kind: 'instrument', id: 'i-nvda' } },
      t(' ใน '),
      { type: 'mention', props: { kind: 'page', id: 'p-thesis' } },
    ],
  },
  {
    type: 'bulletListItem',
    content: 'ข้อแม่',
    children: [
      {
        type: 'bulletListItem',
        content: 'ข้อลูก',
        children: [{ type: 'checkListItem', props: { checked: true }, content: 'หลาน' }],
      },
    ],
  },
  { type: 'numberedListItem', content: 'หนึ่ง' },
  { type: 'numberedListItem', content: 'สอง' },
  { type: 'toggleListItem', content: 'พับได้', children: [para('ข้างใน')] },
  { type: 'quote', content: 'คำพูด\nบรรทัดสอง' },
  { type: 'codeBlock', props: { language: 'ts' }, content: 'const x = 1\n  indented' },
  { type: 'divider' },
  {
    type: 'table',
    content: {
      type: 'tableContent',
      headerRows: 1,
      rows: [{ cells: ['ชื่อ', 'ราคา'] }, { cells: [{ type: 'tableCell', content: [t('NVDA')] }, 'a | b'] }],
    },
  },
  { type: 'image', props: { url: FILE, name: 'chart.png', caption: 'กราฟรายได้' } },
  { type: 'file', props: { url: FILE, name: 'งบ Q3.pdf', size: 1234 } },
  { type: 'subpage', props: { pageId: 'p-child' } },
]

describe('renderMarkdown', () => {
  it('NOTE-13: renders headings, styles, links, mentions, nested lists, table, code, media and sub-pages', () => {
    const md = renderMarkdown(DOC, ctx)
    expect(md).toContain('# ตัว**หนา**และปกติ')
    expect(md).toContain('[*สเปก*](https://example.com/spec)')
    expect(md).toContain('@[instrument-i-nvda](mention:instrument:i-nvda)')
    expect(md).toContain('@[page-p-thesis](mention:page:p-thesis)')
    expect(md).toMatch(/^- ข้อแม่\n {2}- ข้อลูก\n {4}- \[x\] หลาน$/m)
    expect(md).toMatch(/^1\. หนึ่ง\n2\. สอง$/m)
    expect(md).toMatch(/^\+ พับได้\n\n {2}ข้างใน$/m)
    expect(md).toMatch(/^> คำพูด\n> บรรทัดสอง$/m)
    expect(md).toMatch(/^```ts\nconst x = 1\n {2}indented\n```$/m)
    expect(md).toMatch(/^---$/m)
    expect(md).toMatch(/^\| ชื่อ \| ราคา \|\n\| --- \| --- \|\n\| NVDA \| a \\\| b \|$/m)
    expect(md).toContain(`![กราฟรายได้](${FILE})`)
    expect(md).toContain(`[📎 งบ Q3.pdf](${FILE})`)
    expect(md).toContain('@[page-p-child](mention:page:p-child)')
  })

  it('labels mentions with their id when no context is given', () => {
    expect(renderMarkdown([para([{ type: 'mention', props: { kind: 'page', id: 'abc' } }])])).toBe(
      '@[abc](mention:page:abc)',
    )
  })

  it('skips empty paragraphs, empty upload placeholders and unknown block types but keeps their children', () => {
    const d = [
      para(''),
      { type: 'image', props: { url: '' } },
      { type: 'subpage', props: { pageId: '' } },
      { type: 'diagram', children: [para('ลูกของบล็อกที่ไม่รู้จัก')] },
      { type: 'paragraph', children: [para('ลูกของย่อหน้าว่าง')] },
      para('จบ'),
    ] as unknown as NoteBlock[]
    expect(renderMarkdown(d, ctx)).toBe('ลูกของบล็อกที่ไม่รู้จัก\n\nลูกของย่อหน้าว่าง\n\nจบ')
  })

  it('escapes inline syntax and line starts so text stays text', () => {
    const d = [para('# ไม่ใช่หัวข้อ'), para('1. ไม่ใช่ลิสต์'), para('a * b [c] `d` ~~e~~ <u> snake_case'), para('- ขีด')]
    expect(roundTrip(d)).toEqual(d.map((b) => ({ type: 'paragraph', content: [t(b.content as string)] })))
  })

  it('renders heading levels, a table without header row and code with backtick fences', () => {
    const md = renderMarkdown(
      [
        { type: 'heading', props: { level: 2 }, content: 'สอง' },
        { type: 'heading', props: { level: 3 }, content: 'สาม' },
        { type: 'table', content: { type: 'tableContent', rows: [{ cells: ['a', 'b'] }] } },
        { type: 'codeBlock', props: { language: 'text' }, content: [t('```\nx')] },
      ],
      ctx,
    )
    expect(md).toContain('## สอง')
    expect(md).toContain('### สาม')
    expect(md).toContain('|  |  |\n| --- | --- |\n| a | b |')
    expect(md).toContain('````\n```\nx\n````')
  })

  it('renderInline: code spans, combined styles, whitespace before delimiters, unknown inline content', () => {
    expect(renderInline([t('a`b', { code: true })], ctx)).toBe('``a`b``')
    expect(renderInline([t(' x ', { code: true })], ctx)).toBe('`  x  `')
    expect(renderInline([t('ก'), t(' ข', { bold: true }), t('ค', { bold: true, italic: true })], ctx)).toBe(
      'ก **ข*ค***',
    )
    expect(renderInline([t('u', { underline: true }), t('s', { strike: true })], ctx)).toBe('<u>u</u>~~s~~')
    expect(renderInline([{ type: 'custom', content: [t('ข้างใน')] }, 42, 'ตรง ๆ'], ctx)).toBe('ข้างในตรง ๆ')
    expect(renderInline([{ type: 'link', href: 'https://a.b/x y', content: 'ลิงก์' }], ctx)).toBe(
      '[ลิงก์](https://a.b/x%20y)',
    )
    expect(renderInline(undefined, ctx)).toBe('')
  })
})

describe('parseMarkdown', () => {
  it('NOTE-09: parses the supported block subset', () => {
    const md = [
      '# หัวข้อ',
      '',
      '### ย่อย',
      '',
      '#### ลึก',
      '',
      'บรรทัดหนึ่ง',
      'บรรทัดสอง',
      '',
      '- a',
      '  - b',
      '- [x] done',
      '- [ ] todo',
      '1. one',
      '2. two',
      '+ toggle',
      '',
      '> quote',
      '> more',
      '',
      '```ts',
      'const x = 1',
      '  indented',
      '```',
      '',
      '---',
      '',
      '<!-- a comment is dropped -->',
      '| h1 | h2 |',
      '| --- | :-: |',
      '| a \\| b | c |',
      '',
      `![กราฟ](${FILE})`,
      '',
      `[📎 งบ.pdf](${FILE})`,
      '',
      `[ลิงก์ธรรมดา](${FILE})`,
    ].join('\n')
    const blocks = parseMarkdown(md)
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'heading',
      'heading',
      'paragraph',
      'bulletListItem',
      'checkListItem',
      'checkListItem',
      'numberedListItem',
      'numberedListItem',
      'toggleListItem',
      'quote',
      'codeBlock',
      'divider',
      'table',
      'image',
      'file',
      'paragraph',
    ])
    expect(blocks[1]!.props).toEqual({ level: 3 })
    expect(blocks[2]!.props).toEqual({ level: 3 })
    expect(blocks[3]!.content).toEqual([t('บรรทัดหนึ่ง\nบรรทัดสอง')])
    expect(blocks[4]!.children).toEqual([{ type: 'bulletListItem', content: [t('b')] }])
    expect(blocks[5]!.props).toEqual({ checked: true })
    expect(blocks[6]!.props).toEqual({ checked: false })
    expect(blocks[10]!.content).toEqual([t('quote\nmore')])
    expect(blocks[11]).toEqual({ type: 'codeBlock', props: { language: 'ts' }, content: 'const x = 1\n  indented' })
    const table = blocks[13]!.content as { headerRows?: number; rows: { cells: { content: unknown }[] }[] }
    expect(table.headerRows).toBe(1)
    expect(table.rows[1]!.cells.map((c) => c.content)).toEqual([[t('a | b')], [t('c')]])
    expect(blocks[14]!.props).toEqual({ url: FILE, name: 'กราฟ', caption: 'กราฟ' })
    expect(blocks[15]!.props).toEqual({ url: FILE, name: 'งบ.pdf' })
  })

  it('parses inline styles, links, mentions, autolinks and <br>', () => {
    expect(parseInline('**หนา** *เอียง* ~~ฆ่า~~ <u>ใต้</u> `โค้ด`')).toEqual([
      t('หนา', { bold: true }),
      t(' '),
      t('เอียง', { italic: true }),
      t(' '),
      t('ฆ่า', { strike: true }),
      t(' '),
      t('ใต้', { underline: true }),
      t(' '),
      t('โค้ด', { code: true }),
    ])
    expect(parseInline('***ทั้งคู่***')).toEqual([t('ทั้งคู่', { bold: true, italic: true })])
    expect(parseInline('__หนา__ และ _เอียง_ แต่ snake_case_name คงเดิม')).toEqual([
      t('หนา', { bold: true }),
      t(' และ '),
      t('เอียง', { italic: true }),
      t(' แต่ snake_case_name คงเดิม'),
    ])
    expect(parseInline('ดู [เว็บ](https://a.b "title") กับ <https://c.d> และ ![รูป](https://img/x.png)')).toEqual([
      t('ดู '),
      { type: 'link', href: 'https://a.b', content: [t('เว็บ')] },
      t(' กับ '),
      { type: 'link', href: 'https://c.d', content: [t('https://c.d')] },
      t(' และ '),
      { type: 'link', href: 'https://img/x.png', content: [t('รูป')] },
    ])
    expect(parseInline('@[NVDA](mention:instrument:abc-1) และ @[หน้า](mention:page:p_2)')).toEqual([
      { type: 'mention', props: { kind: 'instrument', id: 'abc-1' } },
      t(' และ '),
      { type: 'mention', props: { kind: 'page', id: 'p_2' } },
    ])
    expect(parseInline('a<br>b<br/>c')).toEqual([t('a\nb\nc')])
    expect(parseInline('[](<https://a.b/x y>)')).toEqual([
      { type: 'link', href: 'https://a.b/x y', content: [t('https://a.b/x y')] },
    ])
  })

  it('keeps unsafe links, unmatched delimiters and lone markers as text', () => {
    expect(parseInline('[x](javascript:alert(1))')).toEqual([t('[x](javascript:alert(1))')])
    expect(parseInline('[คลิก](javascript:void)')).toEqual([t('คลิก')])
    expect(parseInline('2 * 3 และ a ** b และ ~~ ไม่ปิด และ `ไม่ปิด และ ___ และ \\*ดาว\\*')).toEqual([
      t('2 * 3 และ a ** b และ ~~ ไม่ปิด และ `ไม่ปิด และ ___ และ *ดาว*'),
    ])
    expect(parseInline('@[x](mention:user:1) [ไม่ปิด')).toEqual([t('@x [ไม่ปิด')])
  })

  it('handles tabs, CRLF, tilde fences, an unterminated fence and a table without header', () => {
    const blocks = parseMarkdown('- a\r\n\t- b\r\n\r\n~~~\r\ncode\r\n~~~\r\n\r\n|  |  |\r\n|---|---|\r\n| x | y |\r\n\r\n```\nopen')
    expect(blocks.map((b) => b.type)).toEqual(['bulletListItem', 'codeBlock', 'table', 'codeBlock'])
    expect(blocks[0]!.children?.[0]?.content).toEqual([t('b')])
    expect((blocks[2]!.content as { headerRows?: number }).headerRows).toBeUndefined()
    expect(blocks[3]!.content).toBe('open')
  })

  it('nests non-list children after a blank line and flattens absurd depth', () => {
    const blocks = parseMarkdown('ย่อหน้า\n\n  ลูกของย่อหน้า\n\nถัดไป')
    expect(blocks).toHaveLength(2)
    expect(blocks[0]!.children).toEqual([{ type: 'paragraph', content: [t('ลูกของย่อหน้า')] }])
    const deep = Array.from({ length: 30 }, (_, i) => `${'  '.repeat(i)}- ชั้น ${i}`).join('\n')
    let depth = 0
    let node: NoteBlock | undefined = parseMarkdown(deep)[0]
    while (node?.children?.length) {
      depth += 1
      node = node.children[0]
    }
    expect(depth).toBeLessThanOrEqual(19)
  })

  it('empty and whitespace-only input → no blocks', () => {
    expect(parseMarkdown('')).toEqual([])
    expect(parseMarkdown('  \n\n\t\n')).toEqual([])
  })
})

describe('round trip', () => {
  it('NOTE-13: render → parse → render is a fixed point for the supported subset', () => {
    const md1 = renderMarkdown(DOC, ctx)
    const md2 = renderMarkdown(parseMarkdown(md1), ctx)
    expect(md2).toBe(md1)
  })

  it('keeps block structure and text through a round trip', () => {
    const d: NoteBlock[] = [
      { type: 'heading', props: { level: 2 }, content: [t('สมมติฐาน')] },
      { type: 'bulletListItem', content: [t('รายได้ data center โต '), t('40%', { bold: true })] },
      { type: 'checkListItem', props: { checked: false }, content: [t('ตรวจงบ Q3')] },
      { type: 'codeBlock', props: { language: 'python' }, content: 'print("hi")' },
    ]
    expect(roundTrip(d)).toEqual(d)
  })
})

describe('splitTitle', () => {
  it('NOTE-13: takes a leading H1 as the page title', () => {
    const blocks = parseMarkdown('# NVDA — *thesis* [link](https://x.y)\n\nเนื้อหา')
    expect(splitTitle(blocks)).toEqual({ title: 'NVDA — thesis link', body: [para([t('เนื้อหา')])] })
  })

  it('leaves the body alone when there is no leading H1', () => {
    const blocks = parseMarkdown('## ไม่ใช่ชื่อ\n\nเนื้อหา')
    expect(splitTitle(blocks)).toEqual({ title: '', body: blocks })
    expect(splitTitle([])).toEqual({ title: '', body: [] })
    expect(splitTitle([{ type: 'heading', props: { level: 1 }, content: '  ' }]).title).toBe('')
    expect(splitTitle([{ type: 'heading', content: 'ชื่อ' }]).title).toBe('ชื่อ')
  })
})

describe('isSafeHref / FILE_URL_RE', () => {
  it('BR-N2: accepts http(s), mailto, tel and same-origin paths only', () => {
    expect(isSafeHref('https://a.b')).toBe(true)
    expect(isSafeHref(' mailto:a@b.c ')).toBe(true)
    expect(isSafeHref('tel:+66')).toBe(true)
    expect(isSafeHref('/notes/1')).toBe(true)
    expect(isSafeHref('//evil.com')).toBe(false)
    expect(isSafeHref('/\\evil.com')).toBe(false)
    expect(isSafeHref('javascript:alert(1)')).toBe(false)
    expect(isSafeHref('java\nscript:alert(1)')).toBe(false)
    expect(FILE_URL_RE.test(FILE)).toBe(true)
    expect(FILE_URL_RE.test('/api/files/../x')).toBe(false)
  })
})

describe('database blocks (NOTE-17)', () => {
  const db = { type: 'database', props: { databaseId: 'd1' } } as NoteBlock
  it('NOTE-17: a database renders as its title and a pipe table when the context has its data', () => {
    const md = renderMarkdown([db], {
      ...ctx,
      databaseTable: (id) => (id === 'd1' ? { title: 'แผนซื้อ', header: ['ชื่อ', 'ราคา'], rows: [['ซื้อ | VOO', '650'], ['PTT']] } : undefined),
    })
    expect(md).toBe(['**แผนซื้อ**', '', '| ชื่อ | ราคา |', '| --- | --- |', '| ซื้อ \\| VOO | 650 |', '| PTT |  |'].join('\n'))
  })
  it('NOTE-17: without its data (or columns) a database block is left out', () => {
    expect(renderMarkdown([db], ctx)).toBe('')
    expect(renderMarkdown([db], { ...ctx, databaseTable: () => ({ title: 'x', header: [], rows: [] }) })).toBe('')
  })
})
