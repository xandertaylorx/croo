import type { Item, PreviewDto } from './shared/ipc.js'
import { toolByName, type Preview } from './tools/index.js'
import { collapseContext, diffLines } from './tools/diff.js'
import type { AttachmentView } from './shared/ipc.js'
import type { Msg } from './types.js'

const MAX_RESULT = 4000
export const COMPACTED_NOTE = 'Earlier messages were summarized to free up context'
const MAX_DIFF_LINES = 400

export const clip = (s: string) => (s.length > MAX_RESULT ? s.slice(0, MAX_RESULT) + '\n… (clipped)' : s)

type UserMsg = Extract<Msg, { role: 'user' }>

export function viewAttachments(m: UserMsg): AttachmentView[] | undefined {
  const out: AttachmentView[] = [
    ...(m.images ?? []).map((i) => ({ name: i.name, kind: 'image' as const, dataUrl: `data:${i.mime};base64,${i.data}`, size: Math.round((i.data.length * 3) / 4) })),
    ...(m.attached ?? []).map((f) => ({ name: f.name, kind: 'file' as const, size: Buffer.byteLength(f.text) })),
  ]
  return out.length ? out : undefined
}

/**
 * Cut the conversation back to just before the n-th (0-based) user message and return that message, so it can
 * be edited or sent again. Returns null if there is no such message.
 */
export function rewindTo(messages: Msg[], ordinal: number): UserMsg | null {
  let seen = -1
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]
    if (m.role === 'user' && !m.auto && ++seen === ordinal) {
      messages.length = i
      return m
    }
  }
  return null
}

/** How many messages the user has typed: the number the next one (its turn) gets. */
export const typedCount = (messages: Msg[]) => messages.filter((m) => m.role === 'user' && !m.auto).length

/** The note an automatic message is shown as. */
/** Stands in for a reply the model left empty, so providers that refuse empty turns accept the history. */
export const EMPTY_REPLY = '(no reply)'

const autoNote = (m: UserMsg) => m.display ?? 'Croo continued automatically'

/** Turn saved model messages back into what the chat shows. */
export function toItems(messages: Msg[]): Item[] {
  const results = new Map<string, Extract<Msg, { role: 'tool' }>>()
  for (const m of messages) if (m.role === 'tool') results.set(m.toolCallId, m)

  const items: Item[] = []
  for (const m of messages) {
    if (m.summaryBefore) items.push({ kind: 'note', text: COMPACTED_NOTE, detail: m.summaryBefore })
    if (m.role === 'user' && m.auto) items.push({ kind: 'note', text: autoNote(m) })
    else if (m.role === 'user') items.push({ kind: 'user', text: m.display ?? m.content, attachments: viewAttachments(m), seconds: m.seconds })
    else if (m.role === 'assistant') {
      if (m.thinking?.trim()) items.push({ kind: 'thinking', text: m.thinking, done: true })
      if (m.content.trim() && m.content !== EMPTY_REPLY) items.push({ kind: 'assistant', text: m.content })
      for (const c of m.toolCalls ?? []) {
        let summary = ''
        try {
          summary = toolByName(c.name)?.summarize(c.args) ?? ''
        } catch {}
        const r = results.get(c.id)
        const status = !r ? 'error' : r.content.startsWith('The user denied') ? 'denied' : r.isError ? 'error' : 'ok'
        const img = r?.images?.[0]
        items.push({ kind: 'tool', name: c.name, summary, status, result: r ? clip(r.content) : 'Cancelled.', image: img ? `data:${img.mime};base64,${img.data}` : undefined, card: r?.card })
      }
    }
  }
  return items
}

export function toPreviewDto(p: Preview): PreviewDto {
  if (p.kind !== 'diff') return p as PreviewDto
  const all = diffLines(p.before, p.after)
  const lines = collapseContext(all, 3)
  const added = all.filter((l) => l.type === '+').length
  const removed = all.filter((l) => l.type === '-').length
  return { kind: 'diff', path: p.path, lines: lines.slice(0, MAX_DIFF_LINES), added, removed, more: Math.max(0, lines.length - MAX_DIFF_LINES) }
}
