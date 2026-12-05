'use client'
/** BlockNote side menu (+ / ⠿) centred on the measured first line of the block (headings use the app type scale). */
import { type FloatingUIOptions, SideMenuController, useBlockNoteEditor } from '@blocknote/react'
import { type JSX, useMemo } from 'react'
import { coreBlockOffset, sideMenuOffsetMiddleware } from './side-menu-offset'

export function AppSideMenuController({ overlap = false }: { overlap?: boolean }): JSX.Element {
  const editor = useBlockNoteEditor()
  const options = useMemo<Partial<FloatingUIOptions>>(() => {
    /** Core's constant for a block without a measurable first line (table, image, file, audio). */
    const fallback = (reference: Element): number => {
      const id = reference.closest('[data-id]')?.getAttribute('data-id')
      const block = id ? editor.getBlock(id) : undefined
      if (!block) return 0
      const accept = editor.schema.blockSpecs[block.type]?.implementation.meta?.fileBlockAccept
      const props: Record<string, unknown> = block.props
      return coreBlockOffset(block.type, Boolean(accept) && !props.url)
    }
    return {
      useFloatingOptions: {
        middleware: [sideMenuOffsetMiddleware(fallback)],
        ...(overlap ? { strategy: 'fixed' as const } : {}),
      },
    }
  }, [editor, overlap])
  return <SideMenuController floatingUIOptions={options} />
}
