/**
 * The BlockNote Dictionary the editor uses (NOTE-02: slash menu and toolbar in Thai). Thai titles / subtexts /
 * groups, plus the English title and aliases kept as search aliases — so both "/ตาราง" and "/table" find the table.
 * The English UI uses BlockNote's own `en` locale.
 */
import type { Dictionary } from '@blocknote/core'
import { en } from '@blocknote/core/locales'
import type { Locale } from '@/domain/enums'
import { blocknoteTh } from './blocknote-th'

type SlashKey = keyof Dictionary['slash_menu']

function uniq(xs: readonly string[]): string[] {
  return [...new Set(xs.map((x) => x.trim()).filter((x) => x.length > 0))]
}

function buildThaiDictionary(): Dictionary {
  const slash = {} as Dictionary['slash_menu']
  for (const key of Object.keys(en.slash_menu) as SlashKey[]) {
    const e = en.slash_menu[key]
    const t = blocknoteTh.slash_menu[key]
    slash[key] = { title: t.title, subtext: t.subtext, group: t.group, aliases: uniq([e.title.toLowerCase(), ...e.aliases, ...t.aliases]) }
  }
  return { ...blocknoteTh, slash_menu: slash }
}

const thai = buildThaiDictionary()

export function dictionaryFor(locale: Locale, emptyDocument: string): Dictionary {
  const base: Dictionary = locale === 'en' ? en : thai
  return { ...base, placeholders: { ...base.placeholders, emptyDocument } }
}
