/**
 * Guard for a bug class that reached production three times: a SERVER component (no
 * 'use client') passing a component reference such as `component={Link}` to an MUI component.
 * React cannot serialise functions to the client, so the page crashes — often only in a
 * rarely-rendered branch (empty states). Use `LinkButton` from `@/ui/LinkButton` (or another
 * small client wrapper) instead.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../../src')

function tsxFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === '__tests__' ? [] : tsxFiles(p)
    return e.name.endsWith('.tsx') ? [p] : []
  })
}

const isClient = (src: string) => /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*['"]use client['"]/.test(src)

describe('server components', () => {
  it('never pass a component reference prop (component={X}) to a client component', () => {
    const offenders: string[] = []
    for (const file of tsxFiles(ROOT)) {
      const src = fs.readFileSync(file, 'utf8')
      if (isClient(src)) continue
      src.split('\n').forEach((line, i) => {
        if (/\bcomponent=\{[A-Z][A-Za-z0-9_.]*\}/.test(line)) offenders.push(`${path.relative(ROOT, file)}:${i + 1}  ${line.trim()}`)
      })
    }
    expect(offenders, `use LinkButton / a client wrapper instead:\n${offenders.join('\n')}`).toEqual([])
  })
})
