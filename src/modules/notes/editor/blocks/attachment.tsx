'use client'
/**
 * Replacement for BlockNote's default `file` block (NOTE-02 attachments). Same type name "file" (BlockNote's
 * paste / drop code falls back to the hard-coded type "file" for any non-image file) and the same props, so the
 * default toolbar buttons (download / rename / replace / caption / delete) keep working, plus `size` (bytes).
 */
import { fileParse } from '@blocknote/core'
import { FilePanelExtension } from '@blocknote/core/extensions'
import { createReactBlockSpec } from '@blocknote/react'
import { type JSX, useSyncExternalStore } from 'react'
import { useT } from '@/i18n/client'
import { formatBytes } from '../../lib/upload-rules'
import { notesMessages } from '../../messages'
import { attachmentConfig, attachmentMeta } from '../block-configs'
import { uploadStore } from '../upload'
import { Glyph } from '@/ui/Glyph'

function AttachmentCard(p: { blockId: string; url: string; name: string; size: number; caption: string; onPick: () => void }): JSX.Element {
  const t = useT(notesMessages).editor.attachment
  // NOT BlockNote's useUploadLoading(): it subscribes in an effect and misses the start event of a block that
  // mounts in the same tick as uploadFile(). A store read during render has no such race.
  const uploading = useSyncExternalStore(
    uploadStore.subscribe,
    () => uploadStore.has(p.blockId),
    () => false,
  )
  if (uploading) {
    return (
      <div className="att att-uploading" role="status">
        <Glyph icon="📎" /> {t.uploading}
      </div>
    )
  }
  if (p.url === '') {
    return (
      <div className="att att-empty" onMouseDown={(e) => e.preventDefault()} onClick={p.onPick}>
        <Glyph icon="📎" /> {t.add}
      </div>
    )
  }
  return (
    <div className="att" contentEditable={false}>
      <Glyph icon="📎" />
      <a href={p.url} download={p.name} className="att-name" aria-label={t.download(p.name)}>
        {p.name}
      </a>
      <span className="att-size">{formatBytes(p.size)}</span>
      {p.caption !== '' && <div className="att-caption">{p.caption}</div>}
    </div>
  )
}

export const createAttachmentBlock = createReactBlockSpec(attachmentConfig, {
  meta: attachmentMeta, // keeps it a "file block" for the toolbar buttons + file panel
  parse: fileParse(),
  render: ({ block, editor }) => (
    <AttachmentCard
      blockId={block.id}
      url={block.props.url}
      name={block.props.name}
      size={block.props.size}
      caption={block.props.caption}
      onPick={() => {
        if (!editor.isEditable) return
        editor.transact(() => editor.getExtension(FilePanelExtension)?.showMenu(block.id))
      }}
    />
  ),
  toExternalHTML: ({ block }) => <a href={block.props.url}>{block.props.name || block.props.url}</a>,
})
