/**
 * Read-only Markdown renderer for AI report bodies (AI-12). Parses with the notes module's pure
 * Markdown parser (`@/domain/markdown`) and renders the blocks with MUI typography — no HTML
 * injection, links only when `isSafeHref`. Works in server and client components.
 */
import Box from '@mui/material/Box'
import Link from '@mui/material/Link'
import Typography from '@mui/material/Typography'
import type { ReactNode } from 'react'
import { isSafeHref, parseMarkdown, type NoteBlock } from '@/domain/markdown'

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

function Inline({ content }: { content: unknown }): ReactNode {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return null
  return content.map((it, i) => {
    if (!isObj(it)) return null
    if (it.type === 'link') {
      const href = typeof it.href === 'string' ? it.href : ''
      const inner = <Inline content={it.content} />
      return isSafeHref(href) ? (
        <Link key={i} href={href} target="_blank" rel="noopener noreferrer">
          {inner}
        </Link>
      ) : (
        <span key={i}>{inner}</span>
      )
    }
    if (it.type === 'mention') {
      const p = isObj(it.props) ? it.props : {}
      return <b key={i}>@{String(p.label ?? p.id ?? '')}</b>
    }
    const text = typeof it.text === 'string' ? it.text : ''
    const st = isObj(it.styles) ? it.styles : {}
    let node: ReactNode = text
    if (st.code) node = <Box component="code" sx={{ fontFamily: 'monospace', fontSize: '0.9em', px: 0.5, borderRadius: 1, bgcolor: 'action.hover' }}>{node}</Box>
    if (st.bold) node = <b>{node}</b>
    if (st.italic) node = <i>{node}</i>
    if (st.strike) node = <s>{node}</s>
    if (st.underline) node = <u>{node}</u>
    return <span key={i}>{node}</span>
  })
}

function Table({ content }: { content: unknown }) {
  const c = isObj(content) ? content : {}
  const rows = Array.isArray(c.rows) ? c.rows : []
  const header = c.headerRows === 1
  return (
    <Box sx={{ overflowX: 'auto', my: 1.5 }}>
      <Box component="table" sx={{ borderCollapse: 'collapse', fontSize: '0.875rem', minWidth: '100%', '& td, & th': { border: 1, borderColor: 'divider', px: 1.25, py: 0.75, textAlign: 'left', verticalAlign: 'top' }, '& th': { bgcolor: 'action.hover', fontWeight: 600 } }}>
        <tbody>
          {rows.map((r, ri) => {
            const cells = isObj(r) && Array.isArray(r.cells) ? r.cells : []
            return (
              <tr key={ri}>
                {cells.map((cell, ci) => {
                  const inner = <Inline content={isObj(cell) && cell.type === 'tableCell' ? cell.content : cell} />
                  return header && ri === 0 ? <th key={ci}>{inner}</th> : <td key={ci}>{inner}</td>
                })}
              </tr>
            )
          })}
        </tbody>
      </Box>
    </Box>
  )
}

function Blocks({ blocks }: { blocks: NoteBlock[] }): ReactNode {
  const out: ReactNode[] = []
  let i = 0
  while (i < blocks.length) {
    const b = blocks[i]!
    if (b.type === 'bulletListItem' || b.type === 'numberedListItem' || b.type === 'checkListItem' || b.type === 'toggleListItem') {
      const type = b.type
      const items: NoteBlock[] = []
      while (i < blocks.length && blocks[i]!.type === type) items.push(blocks[i++]!)
      out.push(
        <Box key={`l${i}`} component={type === 'numberedListItem' ? 'ol' : 'ul'} sx={{ pl: 3, my: 1, '& li': { mb: 0.5 } }}>
          {items.map((it, k) => (
            <li key={k}>
              <Typography variant="body2" component="span">
                {type === 'checkListItem' ? (it.props?.checked ? '☑ ' : '☐ ') : null}
                <Inline content={it.content} />
              </Typography>
              {it.children?.length ? <Blocks blocks={it.children} /> : null}
            </li>
          ))}
        </Box>,
      )
      continue
    }
    const key = `b${i}`
    switch (b.type) {
      case 'heading': {
        const level = b.props?.level === 3 ? 3 : b.props?.level === 2 ? 2 : 1
        out.push(
          <Typography key={key} variant={level === 1 ? 'h5' : level === 2 ? 'h6' : 'subtitle1'} component={level === 1 ? 'h3' : level === 2 ? 'h4' : 'h5'} sx={{ mt: 2.5, mb: 1, fontWeight: 700 }}>
            <Inline content={b.content} />
          </Typography>,
        )
        break
      }
      case 'quote':
        out.push(
          <Box key={key} sx={{ borderLeft: 3, borderColor: 'divider', pl: 1.5, my: 1.5, color: 'text.secondary' }}>
            <Typography variant="body2">
              <Inline content={b.content} />
            </Typography>
          </Box>,
        )
        break
      case 'codeBlock':
        out.push(
          <Box key={key} component="pre" sx={{ p: 1.5, my: 1.5, borderRadius: 2, bgcolor: 'action.hover', overflowX: 'auto', fontSize: '0.8rem', fontFamily: 'monospace' }}>
            {typeof b.content === 'string' ? b.content : <Inline content={b.content} />}
          </Box>,
        )
        break
      case 'divider':
        out.push(<Box key={key} component="hr" sx={{ border: 0, borderTop: 1, borderColor: 'divider', my: 2 }} />)
        break
      case 'table':
        out.push(<Table key={key} content={b.content} />)
        break
      case 'paragraph':
        out.push(
          <Typography key={key} variant="body2" sx={{ my: 1, lineHeight: 1.75 }}>
            <Inline content={b.content} />
          </Typography>,
        )
        break
      default:
        if (b.children?.length) out.push(<Blocks key={key} blocks={b.children} />)
    }
    i++
  }
  return out
}

export function MarkdownView({ markdown }: { markdown: string }) {
  const blocks = parseMarkdown(markdown)
  return (
    <Box sx={{ wordBreak: 'break-word', '& > :first-of-type': { mt: 0 } }}>
      <Blocks blocks={blocks} />
    </Box>
  )
}
