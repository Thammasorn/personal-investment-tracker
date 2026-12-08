// NOTE-02 / NOTE-17: the editor's custom blocks and the server's content whitelist stay in step.
import { describe, expect, it } from 'vitest'
import { NOTE_BLOCK_TYPES } from '@/domain/markdown'
import { attachmentConfig, databaseConfig, subpageConfig } from '../../editor/block-configs'
import { validateContent } from '../page-content'

describe('block parity', () => {
  it('NOTE-17: every custom block type of the editor is accepted by the content validator', () => {
    for (const c of [attachmentConfig, subpageConfig, databaseConfig]) expect(NOTE_BLOCK_TYPES).toContain(c.type)
  })
  it('NOTE-17: a database block holds a uuid (or nothing while it is being created)', () => {
    const id = '0b9c2f4e-1a2b-4c3d-8e9f-001122334455'
    expect(validateContent([{ type: 'database', props: { databaseId: id } }]).ok).toBe(true)
    expect(validateContent([{ type: 'database', props: { databaseId: '' } }]).ok).toBe(true)
    expect(validateContent([{ type: 'database', props: { databaseId: 'not-a-uuid' } }]).ok).toBe(false)
  })
})
