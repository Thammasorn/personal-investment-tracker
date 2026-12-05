// "Blank page" for the template chooser (NOTE-04): no content
// (an empty document, or only empty paragraphs without children).

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

function hasText(content: unknown): boolean {
  if (content === undefined || content === null) return false
  if (typeof content === 'string') return content.length > 0
  if (!Array.isArray(content)) return true // table content or something unknown
  return content.some((ic) => {
    if (typeof ic === 'string') return ic.length > 0
    if (!isObj(ic)) return false
    if (ic.type === 'text') return typeof ic.text === 'string' && ic.text.length > 0
    return true // link, mention, custom inline content
  })
}

export function isBlankContent(content: unknown): boolean {
  if (!Array.isArray(content)) return false
  return content.every(
    (b) =>
      isObj(b) &&
      b.type === 'paragraph' &&
      !hasText(b.content) &&
      (b.children === undefined || (Array.isArray(b.children) && b.children.length === 0)),
  )
}
