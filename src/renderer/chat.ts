import type { ChatEvent, Item, PreviewDto, ToolInfo } from '../shared/ipc.js'
import { h, icon, tildify, type IconName } from './dom.js'
import { Frog, frogDoing, SAYINGS, type FrogState } from './frog.js'
import { renderMarkdown } from './markdown.js'
import { renderCard } from './cards.js'
import { openModelMenu } from './models.js'
import { clampEffort, type Effort } from '../effort.js'
import { openFileInPanel, refreshFiles, refreshGit } from './side.js'
import { actionOf, activityKind, answerStart, changedFiles, countable, groupable, label, summarize, workedFor } from './worklog.js'
import { gitBar, gitStatusNow, onGitStatus } from './gitbar.js'
import { appendOutput, cleanShell, elapsed } from './run.js'
import type { Attachment, AttachmentView, RunKind } from '../shared/ipc.js'
import { attachmentsFromFiles, shrinkImage } from './attach.js'
import { costOf, formatCost } from '../cost.js'
import { bus, croo, getPref, store, type ChatView } from './store.js'
import type { PermissionMode, SlashCommand } from '../shared/ipc.js'
import { voiceControls } from './voice.js'
import { prettyModel } from './format.js'
import { chatToMarkdown, exportName } from '../exportmd.js'

const VERBS: Record<string, [string, string, IconName]> = {
  read_file: ['Reading', 'Read', 'file'],
  write_file: ['Writing', 'Wrote', 'pencil'],
  edit_file: ['Editing', 'Edited', 'pencil'],
  list_files: ['Listing', 'Listed', 'list'],
  grep: ['Searching', 'Searched', 'search'],
  bash: ['Running', 'Ran', 'terminal'],
  multi_edit: ['Editing', 'Edited', 'pencil'],
  web_fetch: ['Fetching', 'Fetched', 'globe'],
  web_search: ['Searching the web for', 'Searched the web for', 'globe'],
  todo_write: ['Planning', 'Plan', 'check'],
  remember: ['Remembering', 'Remembered', 'sparkle'],
  bash_output: ['Reading output of', 'Read output of', 'terminal'],
  bash_kill: ['Stopping', 'Stopped', 'stop'],
  browser: ['Browsing', 'Browsed', 'globe'],
  task: ['Exploring', 'Explored', 'search'],
  skill: ['Loading skill', 'Loaded skill', 'sparkle'],
  propose_plan: ['Proposing plan', 'Proposed plan', 'map'],
  diagnostics: ['Checking', 'Checked', 'check'],
  calculate: ['Calculating', 'Calculated', 'sparkle'],
  weather: ['Checking the weather in', 'Weather in', 'globe'],
  place: ['Looking up', 'Looked up', 'map'],
  route: ['Routing', 'Routed', 'map'],
  flight: ['Tracking', 'Tracked', 'globe'],
  convert: ['Converting', 'Converted', 'refresh'],
  time_in: ['Checking the time in', 'Time in', 'globe'],
}
const TITLES: Record<string, string> = {
  bash: 'Run this command?',
  write_file: 'Write this file?',
  edit_file: 'Make this edit?',
  read_file: 'Read this file?',
  list_files: 'List these files?',
  grep: 'Search the project?',
  multi_edit: 'Make these edits?',
  web_fetch: 'Fetch this page?',
  browser: 'Open this page?',
  propose_plan: 'Approve this plan?',
  hooks: 'Run this folder’s hooks?',
  task: 'Start a research subagent?',
  skill: 'Load this skill?',
  bash_output: 'Read this command’s output?',
  bash_kill: 'Stop this command?',
}
/** MCP tools are named mcp__server__tool; show them as "Called github · create_issue". */
const mcpLabel = (name: string) => name.split('__').slice(1).join(' · ')
const verb = (name: string, running: boolean): string => VERBS[name]?.[running ? 0 : 1] ?? (name.startsWith('mcp__') ? `${running ? 'Calling' : 'Called'} ${mcpLabel(name)}` : name)

interface Mounted {
  view: ChatView
  els: Map<Item, HTMLElement>
  thread: HTMLElement
  scroll: HTMLElement
  status: HTMLElement
  input: HTMLTextAreaElement
  send: HTMLButtonElement
  frog: Frog
  mode: HTMLButtonElement
  chip: HTMLButtonElement
  effort: HTMLButtonElement
  tray: HTMLElement
  queue: HTMLElement
  tasks: HTMLElement
  /** The strip under the message box: folder, branch, tokens, cost and the context ring. */
  foot: HTMLElement
  toolsBtn: HTMLButtonElement
  hero: HTMLElement | null
  stick: boolean
  /** Rows of the work log: calls of one kind in a row share a row ("Read 3 files"). */
  groups: Group[]
  /** Each reply to a message: its work (folded under "Worked for…") and then its answer. */
  turns: Turn[]
  lastUser?: Extract<Item, { kind: 'user' }>
}

interface Group {
  el: HTMLElement
  head: HTMLButtonElement
  body: HTMLElement
  dot: HTMLElement
  items: Item[]
  /** What the row is for (see activityKind): read, edit, command, think... */
  kind: string
}

interface Turn {
  el: HTMLElement
  head: HTMLButtonElement
  work: HTMLElement
  answer: HTMLElement
  items: Item[]
  /** The message this turn answers; its `seconds` is how long the turn took. */
  user?: Extract<Item, { kind: 'user' }>
  /** Finished: the work folds away and the answer moves out from under it. */
  done: boolean
  stopped?: boolean
}

let m: Mounted | null = null
const open = new WeakSet<Item>()
/** A row or turn the user opened or closed by hand; otherwise rows stay folded and a turn is open while it runs. */
const groupChoice = new WeakMap<HTMLElement, boolean>()
const dirty = new Set<Item>()
const started = new WeakMap<Item, number>()
let raf = 0

const running = (v: ChatView) => v.status !== 'idle'

const fmtTokens = (n: number) => (n < 1000 ? String(Math.round(n)) : n < 10000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n / 1000)}k`)

/** "12s · ~3.4k tokens": time so far and what the turn has used (estimated until the provider reports it). */
function metaText(v: ChatView): string {
  const live = running(v)
  const parts: string[] = []
  if (live && v.t0) parts.push(elapsed(performance.now() - v.t0))
  const out = (v.tokens?.output ?? 0) + (live ? (v.streamed ?? 0) / 4 : 0)
  const total = inputTokens(v) + out
  if (total >= 1) parts.push(`${live ? '~' : ''}${fmtTokens(total)} tokens`)
  const price = store.state.demo ? undefined : store.state.profiles.find((p) => p.active)?.price
  if (price && price.source !== 'local' && total >= 1) parts.push(`~${formatCost(costOf({ ...(v.tokens ?? { input: 0 }), output: out }, price))}`)
  return parts.join(' · ')
}

/** The status line's clock and tokens, once there is something worth reading (not "4ms"). */
const statusMeta = (v: ChatView) => {
  const t = metaText(v)
  return /^\d+ms\b/.test(t) ? t.replace(/^\d+ms( · )?/, '') : t
}

/** Every input token, whether the provider's cache served it or not. */
const inputTokens = (v: ChatView) => (v.tokens?.input ?? 0) + (v.tokens?.cacheRead ?? 0) + (v.tokens?.cacheWrite ?? 0)


// Keep the clock and the token count moving while a turn runs, without redrawing the thread.
setInterval(() => {
  if (!m || !running(m.view)) return
  const turn = m.turns[m.turns.length - 1]
  if (turn && !turn.done) paintTurn(turn)
  const meta = m.status.querySelector('.status-meta')
  if (meta) meta.textContent = statusMeta(m.view)
  paintFoot()
}, 1000)

onGitStatus(() => paintFoot())

// ---------- items ----------

function renderItem(item: Item): HTMLElement {
  switch (item.kind) {
    case 'user':
      return renderUser(item)
    case 'assistant':
      return h(
        'div',
        { class: `msg assistant${item.commentary ? ' commentary' : ''}` },
        h('div', { class: 'md', html: renderMarkdown(item.text) }),
        sourcesRow(item),
        h('div', { class: 'msg-foot' }, h('button', { class: 'icon-btn small copy-reply', type: 'button', title: 'Copy reply', onClick: (e: Event) => copyReply(e.currentTarget as HTMLElement, item.text) }, icon('copy', 13)), item.meta ? h('span', { class: 'msg-meta' }, item.meta) : null),
      )
    case 'thinking':
      return renderThinking(item)
    case 'error':
      return h('div', { class: 'msg error' }, item.text)
    case 'note':
      return item.detail ? renderNoteCard(item) : h('div', { class: 'msg note' }, item.text)
    case 'tool':
      return renderTool(item)
    case 'confirm':
      return renderConfirm(item)
    case 'changes':
      return renderChanges(item)
  }
}

/** "Changed 3 files": what the turn touched, one click from each file. */
function renderChanges(item: Extract<Item, { kind: 'changes' }>): HTMLElement {
  const { files } = item
  const shown = files.slice(0, 8)
  return h(
    'div',
    { class: 'changes' },
    h('div', { class: 'changes-head' }, icon('pencil', 13), h('span', null, `Changed ${files.length} file${files.length === 1 ? '' : 's'}`), h('button', { class: 'link-btn', type: 'button', onClick: () => bus.changes() }, 'Review changes')),
    ...shown.map((f) => h('button', { class: 'changes-file', type: 'button', title: f, onClick: () => void openFileInPanel(f) }, f)),
    files.length > shown.length ? h('div', { class: 'changes-more' }, `and ${files.length - shown.length} more`) : null,
  )
}

const fmtSize = (n?: number) => (n === undefined ? '' : n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '')

/** A sent attachment: images as thumbnails you can open, files as small cards with their type and size. */
function attCard(a: AttachmentView): HTMLElement {
  if (a.kind === 'image' && a.dataUrl) {
    return h('button', { class: 'att-card image', type: 'button', title: a.name, onClick: () => openLightbox(a) }, h('img', { src: a.dataUrl, alt: a.name }), h('span', { class: 'att-cap' }, a.name))
  }
  const ext = extOf(a.name)
  let hue = 0
  for (const ch of ext) hue = (hue * 31 + ch.charCodeAt(0)) % 360
  return h(
    'div',
    { class: 'att-card file', title: a.name },
    h('span', { class: 'ext', style: `--hue:${hue}` }, (ext || 'file').slice(0, 4)),
    h('span', { class: 'att-meta' }, h('b', null, a.name), h('small', null, [extOf(a.name).toUpperCase() || 'File', fmtSize(a.size)].filter(Boolean).join(' · '))),
  )
}

function openLightbox(a: AttachmentView) {
  const close = () => (box.remove(), document.removeEventListener('keydown', onKey, true))
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), close())
  const box = h('div', { class: 'lightbox', onClick: close }, h('img', { src: a.dataUrl, alt: a.name }), h('span', null, `${a.name}${a.size ? ` · ${fmtSize(a.size)}` : ''}`))
  document.getElementById('modal-root')!.append(box)
  document.addEventListener('keydown', onKey, true)
}

/** The typed text, with @file mentions drawn as small file chips. */
function userText(text: string): (string | Node)[] {
  const out: (string | Node)[] = []
  let last = 0
  for (const mt of text.matchAll(/(^|\s)@([\w./-]*[./][\w./-]*)/g)) {
    const start = (mt.index ?? 0) + mt[1].length
    out.push(text.slice(last, start), h('span', { class: 'mention', title: mt[2] }, icon('file', 12), mt[2]))
    last = start + 1 + mt[2].length
  }
  out.push(text.slice(last))
  return out
}

function copyReply(btn: HTMLElement, text: string) {
  void navigator.clipboard.writeText(text).then(() => {
    btn.replaceChildren(icon('check', 13))
    setTimeout(() => btn.replaceChildren(icon('copy', 13)), 1200)
  })
}

/** Which typed message this is (0-based), the number its checkpoint is saved under. */
const ordinalOf = (v: ChatView, item: Item) => v.items.filter((i) => i.kind === 'user').indexOf(item as Extract<Item, { kind: 'user' }>)

/** Files Croo changed at or after this message can be put back. */
const restorable = (v: ChatView, ordinal: number) => ordinal >= 0 && (v.checkpoints ?? []).some((t) => t >= ordinal)

function renderUser(item: Extract<Item, { kind: 'user' }>): HTMLElement {
  const atts = item.attachments ?? []
  const v = m?.view
  const canRestore = !!v && restorable(v, ordinalOf(v, item))
  const long = item.text.length > 700 || item.text.split('\n').length > 12
  return h(
    'div',
    { class: 'msg user' },
    h(
      'div',
      { class: 'msg-actions' },
      canRestore ? h('button', { class: 'icon-btn small', type: 'button', title: 'Restore files to before this message', onClick: (e: Event) => void restoreFrom(item, e.currentTarget as HTMLElement) }, icon('undo', 13)) : null,
      h('button', { class: 'icon-btn small', type: 'button', title: 'Edit and resend', onClick: () => startEdit(item) }, icon('pencil', 13)),
    ),
    atts.length ? h('div', { class: 'att-cards' }, atts.map(attCard)) : null,
    item.text ? h('div', { class: `bubble ${long && !open.has(item) ? 'clamped' : ''}` }, ...userText(item.text)) : null,
    long ? h('button', { class: 'bubble-more', type: 'button', onClick: () => (open.has(item) ? open.delete(item) : open.add(item), touch(item)) }, open.has(item) ? 'Show less' : 'Show more') : null,
  )
}

/** Turn a sent message into a box you can edit; resending replaces everything after it. */
function startEdit(item: Extract<Item, { kind: 'user' }>) {
  if (!m || running(m.view)) return
  const el = m.els.get(item)
  if (!el) return
  const area = h('textarea', { class: 'edit-area', rows: 2, spellcheck: 'true' })
  area.value = item.text
  const ordinal = ordinalOf(m.view, item)
  const undo = h('input', { type: 'checkbox', class: 'edit-undo' }) as HTMLInputElement
  undo.checked = restorable(m.view, ordinal)
  const go = () => void rerun(item, area.value.trim(), undo.checked)
  const grow = () => ((area.style.height = 'auto'), (area.style.height = Math.min(area.scrollHeight, 260) + 'px'))
  area.addEventListener('input', grow)
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (e.preventDefault(), go())
    else if (e.key === 'Escape') (e.stopPropagation(), touch(item))
  })
  const form = h(
    'div',
    { class: 'msg user editing' },
    h(
      'div',
      { class: 'edit-box' },
      item.attachments?.length ? h('div', { class: 'att-cards' }, item.attachments.map(attCard)) : null,
      area,
      h(
        'div',
        { class: 'edit-foot' },
        restorable(m.view, ordinal)
          ? h('label', { class: 'edit-undo-row' }, undo, h('small', null, 'Replaces everything after this message, and undoes Croo’s file changes since'))
          : h('small', null, 'Replaces everything after this message.'),
        h('span', { class: 'push-right' }), h('button', { class: 'btn ghost small', type: 'button', onClick: () => touch(item) }, 'Cancel'), h('button', { class: 'btn primary small', type: 'button', onClick: go }, 'Resend')),
    ),
  )
  el.replaceWith(form)
  m.els.set(item, form)
  requestAnimationFrame(() => (grow(), area.focus()))
}

/** Cut the chat back to just before `item`, then send `text` (with the same attachments) as a fresh message. */
async function rerun(item: Extract<Item, { kind: 'user' }>, text: string, restoreFiles = false) {
  if (!m || !text) return
  const v = m.view
  const ordinal = ordinalOf(v, item)
  const res = await croo.rewind(v.id, ordinal, restoreFiles)
  if (!res.ok) return void push(v, { kind: 'error', text: res.error })
  for (const it of v.items.slice(v.items.indexOf(item))) remove(it)
  v.checkpoints = (v.checkpoints ?? []).filter((t) => t < ordinal)
  if (res.restored.length) {
    refreshFiles()
    void refreshGit()
  }
  await sendMessage(v, text, res.attachments)
}

const listFiles = (files: string[]) => (files.length > 3 ? `${files.slice(0, 3).join(', ')} and ${files.length - 3} more` : files.join(', '))

/** Put the files Croo changed at and after this message back, keeping the conversation. Asks first. */
async function restoreFrom(item: Item, anchor: HTMLElement) {
  if (!m || running(m.view)) return
  const v = m.view
  const ordinal = ordinalOf(v, item)
  const files = await croo.changedFiles(v.id, ordinal)
  if (!files.length) return
  document.querySelector('.restore-pop')?.remove()
  const close = () => (pop.remove(), document.removeEventListener('mousedown', outside, true))
  const outside = (e: MouseEvent) => !pop.contains(e.target as Node) && close()
  const go = async () => {
    close()
    const r = await croo.restore(v.id, ordinal)
    if (!r.ok) return void push(v, { kind: 'error', text: r.error })
    push(v, { kind: 'note', text: `Restored ${r.restored.length} file${r.restored.length === 1 ? '' : 's'} to before this message: ${listFiles(r.restored)}` })
    refreshFiles()
    void refreshGit()
  }
  const pop = h(
    'div',
    { class: 'restore-pop' },
    h('b', null, `Restore ${files.length} file${files.length === 1 ? '' : 's'}?`),
    h('small', null, 'Croo’s changes from this message on are undone. The conversation stays, and changes made by commands are not tracked.'),
    h('ul', null, files.slice(0, 8).map((f) => h('li', null, f)), files.length > 8 ? h('li', null, `… ${files.length - 8} more`) : null),
    h('div', { class: 'restore-actions' }, h('button', { class: 'btn ghost small', type: 'button', onClick: close }, 'Cancel'), h('button', { class: 'btn primary small', type: 'button', onClick: () => void go() }, 'Restore')),
  )
  anchor.closest('.msg')?.append(pop)
  document.addEventListener('mousedown', outside, true)
}

/** Undo the file changes of the last turn. */
async function undoLast(btn: HTMLElement) {
  if (!m) return
  const last = [...m.view.items].reverse().find((i) => i.kind === 'user')
  if (last) await restoreFrom(last, m.els.get(last) ?? btn)
}

/** Send the last message again, replacing the reply it got. */
async function retryLast() {
  if (!m || running(m.view)) return
  const last = [...m.view.items].reverse().find((i): i is Extract<Item, { kind: 'user' }> => i.kind === 'user')
  if (last) await rerun(last, last.text)
}

/** A note you can open: the line, with the text behind it (the summary that replaced earlier messages) below. */
function renderNoteCard(item: Extract<Item, { kind: 'note' }>): HTMLElement {
  const isOpen = open.has(item)
  return h(
    'div',
    { class: `msg note-card ${isOpen ? 'open' : ''}` },
    h('button', { class: 'note-bar', type: 'button', onClick: () => (open.has(item) ? open.delete(item) : open.add(item), touch(item)) }, icon('chevron', 12), h('span', null, item.text), h('small', null, isOpen ? 'Hide summary' : 'Show summary')),
    isOpen ? h('div', { class: 'note-body md', html: renderMarkdown(item.detail ?? '') }) : null,
  )
}

/** The last few lines of reasoning, shown as a fading trace while the model is still thinking. */
const traceOf = (text: string) => text.trim().split('\n').filter(Boolean).slice(-4).join('\n')

const duration = (s: number) => (s < 1 ? 'a moment' : s < 60 ? `${Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`)

/** Claude Code style: a quiet "Thought for 4s" row that opens to show the reasoning. */
const seenThinking = new WeakSet<Item>()
function renderThinking(item: Extract<Item, { kind: 'thinking' }>): HTMLElement {
  // "Thinking: Expanded" in Settings opens each block once; the user can still fold it.
  if (!seenThinking.has(item)) (seenThinking.add(item), getPref('thinking') === 'expanded' && open.add(item))
  const isOpen = open.has(item)
  const lastLine = traceOf(item.text)
  return h(
    'div',
    { class: `think ${item.done ? 'done' : 'live'} ${isOpen ? 'open' : ''}` },
    h(
      'button',
      { class: 'think-row', type: 'button', onClick: () => (open.has(item) ? open.delete(item) : open.add(item), touch(item)) },
      icon('chevron', 12),
      h('span', { class: `think-label ${item.done ? '' : 'shimmer'}` }, item.done ? (item.seconds ? `Thought for ${duration(item.seconds)}` : 'Thought') : 'Thinking…'),
      item.done ? null : h('span', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
      !item.done && !isOpen && lastLine ? h('span', { class: 'think-preview' }, lastLine) : null,
    ),
    isOpen ? h('div', { class: 'think-body md', html: renderMarkdown(item.text.trim()) }) : null,
  )
}

/** Close the reasoning block that was streaming, recording how long it took. */
function endThinking(v: ChatView) {
  for (const it of v.items) {
    if (it.kind !== 'thinking' || it.done) continue
    it.done = true
    it.seconds = (performance.now() - (started.get(it) ?? performance.now())) / 1000
    if (m?.view === v) touch(it)
  }
}

const icons = new Map<string, string | null>()

/** The mark at the start of a chip: the site's own icon once it arrives, a coloured initial until then (or when it has none). */
function siteMark(host: string): HTMLElement {
  let hue = 0
  for (const ch of host) hue = (hue * 31 + ch.charCodeAt(0)) % 360
  const mark = h('span', { class: 'src-mark', style: `--hue:${hue}` }, host.charAt(0).toUpperCase())
  const show = (src: string | null) => src && mark.replaceChildren(h('img', { src, alt: '', onError: () => mark.replaceChildren(host.charAt(0).toUpperCase()) }))
  if (icons.has(host)) show(icons.get(host)!)
  else void croo.favicon(host).then((src) => (icons.set(host, src), show(src)))
  return mark
}

function parseSource(url: string): { host: string; rest: string } {
  try {
    const u = new URL(url)
    return { host: u.hostname.replace(/^www\./, ''), rest: (u.pathname + u.search).replace(/^\/$/, '') }
  } catch {
    return { host: url, rest: '' }
  }
}

/** A fetched page as a small chip: the site's icon, its name, and the rest of the address dimmed. */
function sourceChip(url: string, link = false): HTMLElement {
  const { host, rest } = parseSource(url)
  const kids = [siteMark(host), h('b', null, host), rest ? h('small', null, rest) : null]
  return link ? h('a', { class: 'src-chip link', href: url, target: '_blank', rel: 'noreferrer', title: url }, ...kids) : h('span', { class: 'src-chip', title: url }, ...kids)
}

const SOURCES_SHOWN = 4

/** The pages a reply was written from, under it: a few chips, the rest behind "+N". */
function sourcesRow(item: Extract<Item, { kind: 'assistant' }>): HTMLElement | null {
  const urls = item.sources ?? []
  if (!urls.length) return null
  const all = open.has(item)
  const shown = all ? urls : urls.slice(0, SOURCES_SHOWN)
  return h(
    'div',
    { class: 'sources' },
    h('span', { class: 'sources-label' }, urls.length === 1 ? 'Source' : `${urls.length} sources`),
    ...shown.map((u) => sourceChip(u, true)),
    urls.length > SOURCES_SHOWN ? h('button', { class: 'src-more', type: 'button', onClick: () => (open.has(item) ? open.delete(item) : open.add(item), touch(item)) }, all ? 'Show less' : `+${urls.length - SOURCES_SHOWN}`) : null,
  )
}

/** Under a coding turn's last reply: which files it changed. */
function showChanges(v: ChatView) {
  if (v.kind !== 'code') return
  const lastUser = v.items.map((i) => i.kind).lastIndexOf('user')
  const files = changedFiles(v.items.slice(lastUser + 1))
  if (files.length) push(v, { kind: 'changes', files })
}

/** Put the model, time and cost of the turn under its last reply. */
function stampReply(v: ChatView, seconds: number) {
  const lastUser = v.items.map((i) => i.kind).lastIndexOf('user')
  const reply = [...v.items].slice(lastUser + 1).reverse().find((i): i is Extract<Item, { kind: 'assistant' }> => i.kind === 'assistant')
  if (!reply) return
  const model = store.state.profiles.find((p) => p.active)?.model
  const urls = v.items.slice(lastUser + 1).flatMap((i) => (i.kind === 'tool' && i.name === 'web_fetch' && i.status === 'ok' ? [i.summary] : []))
  if (urls.length) reply.sources = [...new Set(urls)]
  reply.meta = [model, seconds >= 1 ? `${seconds.toFixed(1)}s` : '', metaText(v)].filter(Boolean).join(' · ')
  if (m?.view === v) touch(reply)
}

function renderTool(item: Extract<Item, { kind: 'tool' }>): HTMLElement {
  // The task list lives pinned above the message box, not in the thread.
  if (item.name === 'todo_write') return h('div', { class: 'tool-hidden', hidden: true })
  const state =
    item.status === 'running'
      ? h('span', { class: 'spinner' })
      : icon(item.status === 'ok' ? 'check' : item.status === 'denied' ? 'ban' : 'x', 13)
  const expandable = item.status !== 'running' && !!item.result?.trim()
  const row = h(
    'button',
    {
      class: 'tool-row',
      type: 'button',
      disabled: !expandable,
      onClick: () => {
        open.has(item) ? open.delete(item) : open.add(item)
        touch(item)
      },
    },
    h('span', { class: 'tool-verb' }, verb(item.name, item.status === 'running')),
    item.name === 'web_fetch' ? sourceChip(item.summary) : h('span', { class: 'tool-summary' }, item.summary),
    h('span', { class: 'tool-state' }, state),
  )
  const shot = item.image ? h('button', { class: 'tool-shot', type: 'button', title: 'Open screenshot', onClick: () => openLightbox({ name: 'Screenshot', kind: 'image', dataUrl: item.image }) }, h('img', { src: item.image, alt: 'Screenshot' })) : null
  return h('div', { class: `tool ${item.status}` }, row, item.card ? renderCard(item.card) : null, shot, open.has(item) && expandable ? h('pre', { class: 'tool-out' }, item.result) : null)
}

function renderConfirm(item: Extract<Item, { kind: 'confirm' }>): HTMLElement {
  const answer = (a: 'y' | 'n' | 'a') => {
    if (!m) return
    const v = m.view
    void croo.answer(v.id, item.id, a)
    remove(item)
    if (a === 'n') setStatus(v, 'thinking')
    else setStatus(v, 'working', `${verb(item.name, true)} ${item.summary}`, undefined, frogDoing(item.name))
  }
  const title = TITLES[item.name] ?? (item.name.startsWith('mcp__') ? `Use ${mcpLabel(item.name)}?` : 'Allow this?')
  // The plan and a folder's hooks are a yes or no for now, never "always".
  const once = item.name === 'propose_plan' || item.name === 'hooks'
  const manual = store.state.permissionMode === 'manual' || once
  const [yes, no] = item.name === 'propose_plan' ? ['Approve and start', 'Keep planning'] : item.name === 'hooks' ? ['Trust and run', 'Skip hooks'] : ['Allow', 'Deny']
  const p = item.preview
  return h(
    'div',
    { class: `confirm ${p.kind === 'plan' ? 'plan' : ''}` },
    h(
      'div',
      { class: 'confirm-head' },
      h('span', { class: 'confirm-title' }, title),
      p.kind === 'diff' ? h('span', { class: 'confirm-sub' }, p.path) : null,
      p.kind === 'diff' ? h('span', { class: 'confirm-stat' }, h('b', { class: 'add' }, `+${p.added}`), ' ', h('b', { class: 'del' }, `−${p.removed}`)) : null,
    ),
    renderPreview(p),
    h(
      'div',
      { class: 'confirm-actions' },
      h('button', { class: 'btn primary', type: 'button', onClick: () => answer('y') }, yes),
      manual ? null : h('button', { class: 'btn', type: 'button', onClick: () => answer('a') }, `Always allow ${item.name === 'bash' ? 'commands' : item.name === 'edit_file' || item.name === 'write_file' || item.name === 'multi_edit' ? 'edits' : item.name === 'web_fetch' ? 'fetches' : 'this'}`),
      h('button', { class: 'btn ghost', type: 'button', onClick: () => answer('n') }, no),
      h('span', { class: 'confirm-keys' }, once ? `⌘↵ ${yes.toLowerCase()} · esc ${no.toLowerCase()}` : '⌘↵ allow · esc deny'),
    ),
  )
}

function renderPreview(p: PreviewDto): HTMLElement {
  if (p.kind === 'command') return h('pre', { class: 'cmd' }, h('span', { class: 'prompt' }, '$ '), p.command)
  if (p.kind === 'read') return h('pre', { class: 'cmd' }, p.summary)
  if (p.kind === 'plan') return h('div', { class: 'plan-body md', html: renderMarkdown(p.plan) })
  const rows = p.lines.map((l) =>
    l === null
      ? h('div', { class: 'dl gap' }, '⋯')
      : h('div', { class: `dl ${l.type === '+' ? 'add' : l.type === '-' ? 'del' : ''}` }, h('span', { class: 'no' }, String(l.type === '+' ? l.newNo : (l.oldNo ?? ''))), h('span', { class: 'sign' }, l.type === ' ' ? '' : l.type === '+' ? '+' : '−'), h('span', { class: 'tx' }, l.text || ' ')),
  )
  if (p.more) rows.push(h('div', { class: 'dl gap' }, `… ${p.more} more lines`))
  return h('div', { class: 'diff' }, rows)
}

// ---------- running code from the chat ----------

interface Run {
  key: string
  id?: string
  kind: RunKind
  out: string
  status: 'running' | 'ok' | 'failed' | 'stopped'
  exit?: number | null
  t0: number
  ms?: number
  stopping?: boolean
  el?: HTMLElement
}
const runs = new Map<string, Run>()
const runById = new Map<string, Run>()
const runDirty = new Set<Run>()
let runRaf = 0

const blockCode = (block: Element) => block.querySelector('code')?.textContent ?? ''
const runKey = (viewId: string, kind: string, code: string) => `${viewId}|${kind}|${code}`

function schedulePaint(r: Run) {
  runDirty.add(r)
  runRaf ||= requestAnimationFrame(() => {
    runRaf = 0
    for (const x of runDirty) paintRun(x)
    runDirty.clear()
  })
}

function paintRun(r: Run) {
  const el = r.el
  if (!el?.isConnected) return
  const pre = el.querySelector<HTMLElement>('.run-text')!
  const near = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40
  pre.textContent = r.out || (r.status === 'running' ? '' : '(no output)')
  if (near) pre.scrollTop = pre.scrollHeight
  el.className = `run-out ${r.status}`
  const status = el.querySelector<HTMLElement>('.run-status')!
  const took = r.ms !== undefined ? ` · ${elapsed(r.ms)}` : ''
  status.replaceChildren(
    r.status === 'running' ? h('span', { class: 'spinner' }) : icon(r.status === 'ok' ? 'check' : r.status === 'stopped' ? 'stop' : 'x', 13),
    h('span', null, r.status === 'running' ? 'Running…' : r.status === 'ok' ? `Finished${took}` : r.status === 'stopped' ? `Stopped${took}` : `Failed, exit ${r.exit ?? '?'}${took}`),
  )
  const btn = el.previousElementSibling?.querySelector<HTMLElement>('.code-run')
  if (btn) {
    const running = r.status === 'running'
    btn.classList.toggle('stop', running)
    btn.replaceChildren(running ? icon('stop', 11) : icon('play', 11), h('span', null, running ? 'Stop' : 'Run'))
  }
}

function mountRun(block: Element, r: Run) {
  let el = block.nextElementSibling as HTMLElement | null
  if (!el?.classList.contains('run-out')) {
    el = h(
      'div',
      { class: 'run-out' },
      h(
        'div',
        { class: 'run-head' },
        h('span', { class: 'run-status' }),
        h('span', { class: 'push-right' }),
        h('button', { class: 'icon-btn small', type: 'button', title: 'Copy output', onClick: () => void navigator.clipboard.writeText(r.out) }, icon('copy', 14)),
        h('button', { class: 'icon-btn small', type: 'button', title: 'Hide output', onClick: () => (runs.delete(r.key), r.id && runById.delete(r.id), r.el?.remove()) }, icon('x', 14)),
      ),
      h('pre', { class: 'run-text', tabindex: 0 }),
    )
    block.after(el)
  }
  r.el = el
  paintRun(r)
}

/** Put back the output panels under code blocks after a message was re-rendered. */
function restoreRuns(root: ParentNode, viewId: string) {
  for (const block of root.querySelectorAll('.code')) {
    const btn = block.querySelector<HTMLElement>('.code-run')
    if (!btn) continue
    const r = runs.get(runKey(viewId, btn.dataset.kind ?? '', blockCode(block)))
    if (r) mountRun(block, r)
  }
}

async function runBlock(block: Element, btn: HTMLElement) {
  if (!m || m.view.kind !== 'code') return
  const view = m.view
  const kind = btn.dataset.kind as RunKind
  const code = blockCode(block)
  const key = runKey(view.id, kind, code)
  const prev = runs.get(key)
  if (prev?.status === 'running') {
    prev.stopping = true
    if (prev.id) croo.runStop(prev.id)
    return
  }
  if (prev?.id) runById.delete(prev.id)
  const r: Run = { key, kind, out: '', status: 'running', t0: performance.now() }
  runs.set(key, r)
  mountRun(block, r)
  try {
    r.id = await croo.runCode(view.cwd, kind, kind === 'shell' ? cleanShell(code) : code)
    runById.set(r.id, r)
  } catch (e: any) {
    r.status = 'failed'
    r.out = String(e?.message ?? e)
    schedulePaint(r)
  }
}

export function initRuns() {
  // Files dropped on the message box or the thread become attachments.
  croo.onAttach((list, skipped) => void addAttachments(list, [...skipped]))
  const over = (on: boolean) => document.querySelector('.composer')?.classList.toggle('dragging', on)
  window.addEventListener('dragover', (e) => over(!!(e.target as HTMLElement).closest?.('.composer-wrap, .thread, .scroll') && !!m))
  window.addEventListener('dragleave', (e) => !e.relatedTarget && over(false))
  window.addEventListener('drop', () => over(false))
  croo.onRunData((id, data) => {
    const r = runById.get(id)
    if (!r) return
    r.out = appendOutput(r.out, data)
    schedulePaint(r)
  })
  croo.onRunExit((e) => {
    const r = runById.get(e.id)
    if (!r) return
    r.exit = e.code
    r.ms = performance.now() - r.t0
    r.status = r.stopping ? 'stopped' : e.code === 0 ? 'ok' : 'failed'
    schedulePaint(r)
    // A command may have changed files or the repository.
    refreshFiles()
    void refreshGit()
  })
}

// ---------- live updates ----------

function push(v: ChatView, item: Item) {
  v.items.push(item)
  if (m?.view !== v) return
  if (m.hero) leaveWelcome()
  mount(item).classList.add('enter')
  follow()
}

/**
 * Put an item in the thread. A typed message stands alone; everything after it belongs to its turn. In the turn,
 * tool calls and reasoning go in the work log, where calls of one kind in a row share a row; a message before more
 * work is marked as commentary so only the last reply of a turn carries the copy button.
 */
function mount(item: Item): HTMLElement {
  const t = m!
  const el = renderItem(item)
  t.els.set(item, el)
  if (item.kind === 'user') {
    t.thread.insertBefore(el, t.status)
    t.lastUser = item
    return el
  }
  const turn = openTurn(t)
  turn.items.push(item)
  if (turn.done && !groupable(item) && item.kind !== 'confirm') turn.answer.append(el)
  else if (groupable(item)) {
    const kind = activityKind(item)
    const last = turn.work.lastElementChild
    let g = t.groups.find((x) => x.el === last)
    if (!g || g.kind !== kind || kind === 'think') {
      g = newGroup(kind)
      t.groups.push(g)
      turn.work.append(g.el)
    }
    g.body.append(el)
    g.items.push(item)
    paintGroup(g)
    const prev = t.view.items[t.view.items.indexOf(item) - 1]
    if (prev?.kind === 'assistant' && !prev.commentary) {
      prev.commentary = true
      t.els.get(prev)?.classList.add('commentary')
    }
  } else turn.work.append(el)
  paintTurn(turn)
  return el
}

/** The turn new items go into: the one right above the status row, or a new one. */
function openTurn(t: Mounted): Turn {
  const last = t.turns[t.turns.length - 1]
  if (last && last.el === t.status.previousElementSibling) return last
  const head = h('button', { class: 'turn-head', type: 'button', onClick: () => toggleTurn(turn) })
  const work = h('div', { class: 'turn-work' })
  const answer = h('div', { class: 'turn-answer' })
  const turn: Turn = { el: h('div', { class: 'turn' }, head, work, answer), head, work, answer, items: [], user: t.lastUser, done: false }
  t.turns.push(turn)
  t.thread.insertBefore(turn.el, t.status)
  return turn
}

/** The turn ended: its answer moves out from under the work, which folds away. */
function finishTurn(turn: Turn, stopped = false) {
  if (!m || turn.done) return
  for (const it of turn.items.slice(answerStart(turn.items))) {
    const el = m.els.get(it)
    if (el) turn.answer.append(el)
  }
  turn.done = true
  turn.stopped = stopped
  paintTurn(turn)
}

function finishLastTurn(stopped = false) {
  const turn = m?.turns[m.turns.length - 1]
  if (turn) finishTurn(turn, stopped)
}

const turnOpen = (turn: Turn) => groupChoice.get(turn.el) ?? !turn.done

function toggleTurn(turn: Turn) {
  groupChoice.set(turn.el, !turnOpen(turn))
  paintTurn(turn)
}

/** "Working for 12s" while it runs, then "Worked for 2m 31s · Edited 2 files and ran 3 commands". */
function paintTurn(turn: Turn) {
  if (!m) return
  const work = turn.done ? turn.items.slice(0, answerStart(turn.items)) : turn.items
  const steps = work.filter((i) => groupable(i) || i.kind === 'confirm').length
  const open = turnOpen(turn)
  turn.el.classList.toggle('live', !turn.done)
  turn.el.classList.toggle('open', open)
  turn.head.hidden = !steps
  turn.work.hidden = turn.done && (!open || !steps)
  turn.head.setAttribute('aria-expanded', String(open))
  if (!steps) return
  const { text, failed } = summarize(work)
  const secs = turn.done ? turn.user?.seconds : m.view.t0 !== undefined ? (performance.now() - m.view.t0) / 1000 : undefined
  const time = !turn.done
    ? `Working for ${workedFor(secs ?? 0)}`
    : turn.stopped
      ? secs !== undefined ? `Stopped after ${workedFor(secs)}` : 'Stopped'
      : secs !== undefined ? `Worked for ${workedFor(secs)}` : 'Worked'
  turn.head.replaceChildren(
    h('span', { class: `turn-time ${turn.done ? '' : 'shimmer'}` }, time),
    ...(turn.done && text ? [h('span', { class: 'turn-sum' }, text)] : []),
    ...(failed ? [h('span', { class: 'work-fail' }, `${failed} failed`)] : []),
    icon('chevron', 12),
  )
}

const KIND_ICON: Record<string, IconName> = { think: 'brain', edit: 'pencil', command: 'terminal', read: 'file', search: 'search', web: 'globe' }

/** The mark on a row's dot: its kind, or for a tool of its own, that tool's icon. */
function dotIcon(g: Group): IconName {
  if (KIND_ICON[g.kind]) return KIND_ICON[g.kind]
  const name = g.kind.slice('other:'.length)
  return VERBS[name]?.[2] ?? (name.startsWith('mcp__') ? 'plug' : 'wrench')
}

function newGroup(kind: string): Group {
  const head = h('button', { class: 'act-head', type: 'button', onClick: () => toggleGroup(g) })
  const body = h('div', { class: 'act-body' })
  const dot = h('span', { class: 'act-dot', 'aria-hidden': 'true' })
  const g: Group = { el: h('div', { class: `act k-${kind.split(':')[0]}` }, dot, h('div', { class: 'act-main' }, head, body)), head, body, dot, items: [], kind }
  return g
}

function toggleGroup(g: Group) {
  groupChoice.set(g.el, !groupChoice.get(g.el))
  paintGroup(g)
}

/** A row of the work log: one call as it is, several as "Read 3 files" that opens to show each. */
function paintGroup(g: Group) {
  const tools = countable(g.items)
  const live = tools.some((t) => t.status === 'running') || g.items.some((i) => i.kind === 'thinking' && !i.done)
  const failed = tools.filter((t) => t.status === 'error').length
  const solo = g.items.length < 2
  const open = solo || !!groupChoice.get(g.el)
  g.el.classList.toggle('solo', solo)
  g.el.classList.toggle('live', live)
  g.el.classList.toggle('failed', failed > 0)
  g.dot.replaceChildren(icon(dotIcon(g), 12))
  g.head.hidden = solo
  g.body.hidden = !open
  g.head.setAttribute('aria-expanded', String(open))
  if (solo) return
  const own = g.kind.startsWith('other:')
  const text = own ? `${verb(tools[0].name, live)} ×${tools.length}` : label(actionOf(tools[0].name), tools, live)
  g.head.replaceChildren(h('span', { class: `act-label ${live ? 'shimmer' : ''}` }, text), ...(failed ? [h('span', { class: 'work-fail' }, `${failed} failed`)] : []), icon('chevron', 11))
}

/** After a turn ends, repaint its rows and heads. */
function paintGroups() {
  for (const g of m?.groups ?? []) paintGroup(g)
  for (const t of m?.turns ?? []) paintTurn(t)
}

function remove(item: Item) {
  if (!m) return
  const i = m.view.items.indexOf(item)
  if (i >= 0) m.view.items.splice(i, 1)
  m.els.get(item)?.remove()
  m.els.delete(item)
  const g = m.groups.find((x) => x.items.includes(item))
  if (g) {
    g.items.splice(g.items.indexOf(item), 1)
    if (g.items.length) paintGroup(g)
    else (g.el.remove(), m.groups.splice(m.groups.indexOf(g), 1))
  }
  const turn = m.turns.find((x) => x.items.includes(item))
  if (turn) {
    turn.items.splice(turn.items.indexOf(item), 1)
    if (turn.items.length) paintTurn(turn)
    else (turn.el.remove(), m.turns.splice(m.turns.indexOf(turn), 1))
  }
  if (item === m.lastUser) m.lastUser = [...m.view.items].reverse().find((x): x is Extract<Item, { kind: 'user' }> => x.kind === 'user')
}

function touch(item: Item) {
  if (!m) return
  const old = m.els.get(item)
  if (!old) return
  const el = renderItem(item)
  old.replaceWith(el)
  m.els.set(item, el)
  const g = m.groups.find((x) => x.items.includes(item))
  if (g) paintGroup(g)
  const turn = m.turns.find((x) => x.items.includes(item))
  if (turn) paintTurn(turn)
  restoreRuns(el, m.view.id)
  follow()
}

function touchText(item: Item) {
  dirty.add(item)
  raf ||= requestAnimationFrame(() => {
    raf = 0
    for (const it of dirty) {
      const el = m?.els.get(it)
      if (el && it.kind === 'assistant') {
        const md = el.querySelector('.md')
        if (md) (md.innerHTML = renderMarkdown(it.text), m && restoreRuns(md, m.view.id))
      }
      else if (el && it.kind === 'thinking') {
        // Update in place: rebuilding the row on every frame makes it impossible to hover or click.
        const preview = el.querySelector('.think-preview')
        const body = el.querySelector('.think-body')
        const lastLine = traceOf(it.text)
        if (body) {
          const stick = body.scrollHeight - body.scrollTop - body.clientHeight < 40
          body.innerHTML = renderMarkdown(it.text.trim())
          if (stick) body.scrollTop = body.scrollHeight
        }
        if (preview) preview.textContent = lastLine
        else if (!body && lastLine) touch(it)
      }
    }
    dirty.clear()
    follow()
  })
}

function follow() {
  if (m?.stick) m.scroll.scrollTop = m.scroll.scrollHeight
  paintJump()
}

/** The round "jump to latest" button shows once you have scrolled well away from the bottom. */
function paintJump() {
  if (!m) return
  const away = m.scroll.scrollHeight - m.scroll.scrollTop - m.scroll.clientHeight > 240
  m.scroll.parentElement?.querySelector('.jump')?.classList.toggle('show', away)
}

/** `doing` is what the frog acts out while a tool runs. */
function setStatus(v: ChatView, status: ChatView['status'], label = '', note?: string, doing: FrogState = 'working') {
  v.status = status
  v.doing = doing
  v.label = label
  v.note = note
  if (m?.view === v) paintStatus()
  bus.sidebar()
}

function paintStatus() {
  if (!m) return
  const { view: v, status, frog } = m
  status.replaceChildren()
  status.className = `status ${v.status}`
  if (v.status !== 'idle') {
    frog.set(v.status === 'working' ? (v.doing ?? 'working') : v.status)
    const waiting = v.status === 'waiting'
    status.append(
      frog.el,
      h('span', { class: `status-label ${waiting ? '' : 'shimmer'}` }, waiting ? v.label || 'Waiting for your OK' : v.label || 'Thinking…'),
      h('span', { class: 'status-meta' }, statusMeta(v)),
      h('span', { class: 'status-hint' }, waiting ? [h('kbd', null, '⌘↵'), ' allow ', h('kbd', null, 'esc'), ' deny'] : [h('kbd', null, 'esc'), ' to stop']),
    )
  } else if (v.note) {
    frog.set(v.note.startsWith('Stopped') ? 'idle' : v.note.startsWith('Something') ? 'oops' : 'happy')
    const lastTurn = v.items.filter((i) => i.kind === 'user').length - 1
    const undo = v.kind === 'code' && (v.checkpoints ?? []).includes(lastTurn) ? h('button', { class: 'status-btn', type: 'button', title: 'Undo the file changes from this turn', onClick: (e: Event) => void undoLast(e.currentTarget as HTMLElement) }, icon('undo', 12), 'Undo changes') : null
    status.append(frog.el, h('span', { class: 'status-label' }, v.note), h('button', { class: 'status-btn', type: 'button', title: 'Retry', onClick: () => void retryLast() }, icon('refresh', 12), 'Retry'), ...(undo ? [undo] : []))
  }
  syncSend()
  follow()
}

function syncSend() {
  if (!m) return
  const busy = running(m.view)
  const typed = !!m.input.value.trim() || !!m.view.attachments?.length
  // While the agent works, typing turns Stop into "queue this message".
  const stop = busy && !typed
  m.send.replaceChildren(icon(stop ? 'stop' : 'arrowUp', stop ? 16 : 18))
  m.send.classList.toggle('stop', stop)
  m.input.closest('.composer')?.classList.toggle('busy', busy)
  m.send.title = stop ? 'Stop' : busy ? 'Queue (↵ or ⌘↵)' : 'Send'
  m.send.disabled = !busy && !typed
  m.input.placeholder = busy ? 'Queue a message, it sends when this finishes…' : (m.input.dataset.ph ?? m.input.placeholder)
}

// ---------- task list ----------

interface Task {
  text: string
  state: 'done' | 'now' | 'todo'
}

const MARKS: Record<string, Task['state']> = { x: 'done', '~': 'now', ' ': 'todo' }

/** The latest todo_write list in the chat, read back from its result ("[x] step" lines). */
function latestTasks(v: ChatView): { tasks: Task[]; key: string; thisTurn: boolean } | null {
  let lastUser = -1
  let found = -1
  v.items.forEach((it, i) => {
    if (it.kind === 'user') lastUser = i
    if (it.kind === 'tool' && it.name === 'todo_write' && it.status === 'ok' && it.result) found = i
  })
  if (found < 0) return null
  const result = (v.items[found] as Extract<Item, { kind: 'tool' }>).result!
  const tasks = result
    .split('\n')
    .map((l) => /^\[(x|~| )\] (.*)$/.exec(l))
    .filter((x): x is RegExpExecArray => !!x)
    .map((x) => ({ state: MARKS[x[1]], text: x[2] }))
  return tasks.length ? { tasks, key: result, thisTurn: found > lastUser } : null
}

function paintTasks() {
  if (!m) return
  const v = m.view
  const list = latestTasks(v)
  const done = list?.tasks.filter((t) => t.state === 'done').length ?? 0
  const finished = !!list && done === list.tasks.length
  // A finished list from an earlier turn, or one you closed, stays out of the way.
  const show = !!list && v.tasksDismissed !== list.key && (!finished || list.thisTurn)
  m.tasks.hidden = !show
  if (!show || !list) return m.tasks.replaceChildren()
  const open = v.tasksOpen ?? !finished
  const now = list.tasks.find((t) => t.state === 'now')
  m.tasks.className = `tasks ${open ? 'open' : ''} ${finished ? 'finished' : ''}`
  m.tasks.replaceChildren(
    h(
      'div',
      { class: 'tasks-head' },
      h(
        'button',
        { class: 'tasks-toggle', type: 'button', 'aria-expanded': String(open), onClick: () => ((v.tasksOpen = !open), paintTasks()) },
        finished ? h('span', { class: 'task-mark done' }, icon('check', 11)) : h('span', { class: 'tasks-ring', style: `--p:${list.tasks.length ? done / list.tasks.length : 0}` }),
        h('span', { class: 'tasks-title' }, finished ? 'All tasks done' : (now?.text ?? 'Tasks')),
        h('span', { class: 'tasks-count' }, `${done}/${list.tasks.length}`),
        icon('chevronDown', 12),
      ),
      finished ? h('button', { class: 'tasks-x', type: 'button', title: 'Hide', onClick: () => ((v.tasksDismissed = list.key), paintTasks()) }, icon('x', 11)) : null,
    ),
    ...(open ? [h('ol', { class: 'tasks-list' }, list.tasks.map((t) => h('li', { class: `task ${t.state}` }, h('span', { class: 'task-mark' }, t.state === 'done' ? icon('check', 11) : null), h('span', { class: 'task-text' }, t.text))))] : []),
  )
}

function paintQueue() {
  if (!m) return
  const v = m.view
  const q = v.queue ?? []
  m.queue.hidden = !q.length
  m.queue.replaceChildren(
    ...q.map((item, i) =>
      h(
        'div',
        { class: 'queued', title: item.text },
        icon('arrowUp', 12),
        h('span', { class: 'queued-text' }, item.text),
        h('button', { class: 'queued-x', type: 'button', title: 'Remove from queue', onClick: () => (q.splice(i, 1), paintQueue()) }, icon('x', 11)),
      ),
    ),
  )
}

/** The agent finished: send the next queued message, if any. */
function flushQueue(v: ChatView) {
  const next = v.queue?.shift()
  if (m?.view === v) paintQueue()
  if (next) setTimeout(() => void sendMessage(v, next.text, next.atts), 0)
}

export function handleEvent(ev: ChatEvent) {
  const v = store.views.get(ev.chatId)
  if (!v) return
  const last = v.items[v.items.length - 1]
  switch (ev.type) {
    case 'thinking':
      endThinking(v)
      setStatus(v, 'thinking')
      break
    case 'usage':
      v.usage = {
        input: (v.usage?.input ?? 0) + ev.input,
        output: (v.usage?.output ?? 0) + ev.output,
        cacheRead: (v.usage?.cacheRead ?? 0) + (ev.cacheRead ?? 0),
        cacheWrite: (v.usage?.cacheWrite ?? 0) + (ev.cacheWrite ?? 0),
      }
      v.tokens = {
        input: (v.tokens?.input ?? 0) + ev.input,
        output: (v.tokens?.output ?? 0) + ev.output,
        cacheRead: (v.tokens?.cacheRead ?? 0) + (ev.cacheRead ?? 0),
        cacheWrite: (v.tokens?.cacheWrite ?? 0) + (ev.cacheWrite ?? 0),
      }
      v.streamed = 0
      if (m?.view === v) paintFoot()
      break
    case 'reasoning':
      v.streamed = (v.streamed ?? 0) + ev.delta.length
      if (last?.kind === 'thinking' && !last.done) {
        last.text += ev.delta
        if (m?.view === v) touchText(last)
      } else {
        const item: Item = { kind: 'thinking', text: ev.delta, done: false }
        started.set(item, performance.now())
        push(v, item)
      }
      break
    case 'text':
      v.streamed = (v.streamed ?? 0) + ev.delta.length
      endThinking(v)
      if (last?.kind === 'assistant' && last.streaming) {
        last.text += ev.delta
        if (m?.view === v) touchText(last)
      } else push(v, { kind: 'assistant', text: ev.delta, streaming: true })
      break
    case 'textEnd':
      if (last?.kind === 'assistant' && last.streaming) {
        last.streaming = false
        if (!last.text.trim()) m?.view === v ? remove(last) : v.items.pop()
        else if (m?.view === v) touch(last)
      }
      break
    case 'toolRunning':
      endThinking(v)
      push(v, { kind: 'tool', name: ev.name, summary: ev.summary, status: 'running' })
      setStatus(v, 'working', `${verb(ev.name, true)} ${ev.summary}`, undefined, frogDoing(ev.name))
      break
    case 'toolDone': {
      const run = [...v.items].reverse().find((i) => i.kind === 'tool' && i.status === 'running' && i.name === ev.name && i.summary === ev.summary)
      const status = ev.ok ? 'ok' : ev.result === 'denied' ? 'denied' : 'error'
      if (run?.kind === 'tool') {
        run.status = status
        run.result = ev.result
        run.image = ev.image
        run.card = ev.card
        if (m?.view === v) touch(run)
      } else push(v, { kind: 'tool', name: ev.name, summary: ev.summary, status, result: ev.result, image: ev.image, card: ev.card })
      if (ev.name === 'todo_write') {
        v.tasksOpen = undefined
        if (m?.view === v) paintTasks()
      }
      setStatus(v, 'thinking')
      break
    }
    case 'note':
      push(v, { kind: 'note', text: ev.text })
      break
    case 'checkpoints':
      v.checkpoints = ev.turns
      if (m?.view === v) {
        for (const it of v.items) if (it.kind === 'user') touch(it)
        paintStatus()
      }
      break
    case 'planApproved':
      push(v, { kind: 'note', text: 'Plan approved. Plan mode is off and Croo is working in Auto mode.' })
      break
    case 'compacted':
      push(v, { kind: 'note', text: 'Earlier messages were summarized to free up context', detail: ev.summary })
      break
    case 'context':
      v.context = { used: ev.used, window: ev.window }
      if (m?.view === v) paintRing(v)
      break
    case 'confirm':
      endThinking(v)
      push(v, { kind: 'confirm', id: ev.id, name: ev.name, summary: ev.summary, preview: ev.preview })
      setStatus(v, 'waiting', 'Waiting for your OK')
      break
    case 'done':
      refreshFiles()
      void refreshGit()
      endThinking(v)
      timeTurn(v, ev.seconds)
      stampReply(v, ev.seconds)
      setStatus(v, 'idle', '', ev.seconds >= 1 ? `Done in ${ev.seconds.toFixed(1)}s` : 'Done')
      showChanges(v)
      if (m?.view === v) (finishLastTurn(), paintGroups(), paintFoot())
      flushQueue(v)
      break
    case 'cancelled':
      v.queue = []
      if (m?.view === v) paintQueue()
      endThinking(v)
      closeOpenConfirms(v)
      timeTurn(v)
      setStatus(v, 'idle', '', 'Stopped')
      if (m?.view === v) (finishLastTurn(true), paintGroups(), paintFoot())
      break
    case 'error':
      v.queue = []
      if (m?.view === v) paintQueue()
      endThinking(v)
      closeOpenConfirms(v)
      timeTurn(v)
      push(v, { kind: 'error', text: ev.message })
      setStatus(v, 'idle', '', 'Something went wrong')
      if (m?.view === v) (finishLastTurn(true), paintGroups(), paintFoot())
      break
  }
}

/** Record how long the turn took on the message that started it (the main process saves the same number). */
function timeTurn(v: ChatView, seconds?: number) {
  const user = [...v.items].reverse().find((i): i is Extract<Item, { kind: 'user' }> => i.kind === 'user')
  if (user) user.seconds = seconds ?? (v.t0 !== undefined ? (performance.now() - v.t0) / 1000 : undefined)
}

function closeOpenConfirms(v: ChatView) {
  for (const it of [...v.items]) if (it.kind === 'confirm') (m?.view === v ? remove(it) : v.items.splice(v.items.indexOf(it), 1))
  for (const it of v.items) if (it.kind === 'tool' && it.status === 'running') it.status = 'error'
  if (m?.view === v) for (const it of v.items) if (it.kind === 'tool') touch(it)
}

// ---------- the pane ----------

const toView = (a: Attachment): AttachmentView => ({ name: a.name, kind: a.kind, dataUrl: a.kind === 'image' ? a.dataUrl : undefined, size: a.kind === 'image' ? Math.round(((a.dataUrl?.length ?? 0) * 3) / 4) : new Blob([a.text ?? '']).size })

async function sendMessage(v: ChatView, text: string, atts: Attachment[]) {
  if (m) m.stick = true
  v.t0 = performance.now()
  v.tokens = { input: 0, output: 0 }
  v.streamed = 0
  push(v, { kind: 'user', text, attachments: atts.length ? atts.map(toView) : undefined })
  if (m?.view === v) paintTasks()
  setStatus(v, 'thinking')
  const res = await croo.send(v.id, text, atts)
  if (!res.ok) {
    push(v, { kind: 'error', text: res.error })
    setStatus(v, 'idle')
  }
}

async function submit() {
  if (!m) return
  const { view: v, input } = m
  const atts = v.attachments ?? []
  const text = input.value.trim() || (atts.length ? 'See what I attached.' : '')
  if (!text) return
  input.value = ''
  v.draft = ''
  v.attachments = []
  closeMention()
  paintTray()
  autosize()
  if (running(v)) {
    // Busy: line it up behind the current turn.
    ;(v.queue ??= []).push({ text, atts })
    paintQueue()
    syncSend()
    return
  }
  await sendMessage(v, text, atts)
}

// ---------- attachments ----------

const MAX_ATTACHMENTS = 8
let trayNote: string | null = null

function paintTray() {
  if (!m) return
  const atts = m.view.attachments ?? []
  m.tray.hidden = !atts.length && !trayNote
  m.tray.replaceChildren(
    ...atts.map((a, i) =>
      h(
        'div',
        { class: 'att', title: a.name },
        a.kind === 'image' && a.dataUrl ? h('img', { src: a.dataUrl, alt: '' }) : icon('file', 14),
        h('span', null, a.name),
        h('button', { class: 'att-x', type: 'button', title: 'Remove', onClick: () => (atts.splice(i, 1), paintTray(), syncSend()) }, icon('x', 11)),
      ),
    ),
    ...(trayNote ? [h('span', { class: 'att-note' }, trayNote)] : []),
  )
}

async function addAttachments(list: Attachment[], skipped: string[]) {
  if (!m) return
  const v = m.view
  const have = v.attachments ?? (v.attachments = [])
  for (const a of list) {
    if (have.length >= MAX_ATTACHMENTS) {
      skipped.push(a.name)
      continue
    }
    try {
      have.push(a.kind === 'image' ? await shrinkImage(a) : a)
    } catch {
      skipped.push(a.name)
    }
  }
  trayNote = skipped.length ? `Couldn’t attach ${skipped.slice(0, 3).join(', ')}${skipped.length > 3 ? '…' : ''} (too big, or not text or an image)` : null
  if (trayNote) setTimeout(() => ((trayNote = null), paintTray()), 5000)
  paintTray()
  syncSend()
}

// ---------- @file mentions ----------

let mention: { start: number; items: string[]; index: number } | null = null
let mentionTimer = 0

function closeMention() {
  mention = null
  clearTimeout(mentionTimer)
  document.querySelector('.mention-menu')?.remove()
}

function paintMention() {
  if (!m || !mention) return
  const wrap = m.input.closest('.composer-box')
  document.querySelector('.mention-menu')?.remove()
  const mn = mention
  wrap?.append(
    h(
      'div',
      { class: 'mention-menu', role: 'listbox' },
      mn.items.map((rel, i) => {
        const slash = rel.lastIndexOf('/')
        return h('button', { class: `mention-row ${i === mn.index ? 'on' : ''}`, type: 'button', role: 'option', onMousedown: (e: Event) => e.preventDefault(), onClick: () => insertMention(i) }, icon('file', 14), h('span', { class: 'mention-name' }, rel.slice(slash + 1)), slash >= 0 ? h('small', null, rel.slice(0, slash)) : null)
      }),
    ),
  )
  document.querySelector('.mention-row.on')?.scrollIntoView({ block: 'nearest' })
}

function insertMention(i: number) {
  if (!m || !mention) return
  const t = m.input
  const rel = mention.items[i]
  const at = t.selectionStart
  t.value = `${t.value.slice(0, mention.start)}@${rel} ${t.value.slice(at)}`
  const caret = mention.start + rel.length + 2
  t.setSelectionRange(caret, caret)
  closeMention()
  t.dispatchEvent(new Event('input'))
  t.focus()
}

function updateMention() {
  if (!m || m.view.kind !== 'code') return closeMention()
  const t = m.input
  const before = t.value.slice(0, t.selectionStart)
  const hit = before.match(/(^|\s)@([\w./-]*)$/)
  if (!hit) return closeMention()
  const start = before.length - hit[2].length - 1
  clearTimeout(mentionTimer)
  mentionTimer = window.setTimeout(async () => {
    if (!m) return
    const items = await croo.searchFiles(m.view.cwd, hit[2])
    if (!m || !items.length) return closeMention()
    mention = { start, items, index: 0 }
    paintMention()
  }, 80)
}

function autosize() {
  if (!m) return
  const t = m.input
  t.style.height = 'auto'
  t.style.height = Math.min(t.scrollHeight, 220) + 'px'
}

export function focusComposer() {
  m?.input.focus()
}

const allChats = () => [...store.state.workspaces.flatMap((w) => w.chats), ...store.state.chats]

/** The header title follows the chat's name as it changes (it is named after the first message). */
let voiceRefresh: (() => void) | null = null
export const refreshVoice = () => voiceRefresh?.()

/** Save this chat as a markdown file. */
async function exportCurrent() {
  if (!m) return
  const v = m.view
  const title = document.querySelector('.chat-title')?.textContent || 'Chat'
  const folder = store.state.workspaces.find((w) => w.path === v.cwd)
  const model = store.state.profiles.find((p) => p.active)?.model
  const saved = await croo.exportChat(exportName(title), chatToMarkdown(v.items, { title, folder: v.kind === 'code' ? folder?.name : undefined, model }))
  if (saved) setStatus(v, 'idle', '', 'Chat exported')
}

export function refreshHeader() {
  if (!m) return
  const title = allChats().find((c) => c.id === m!.view.id)?.title
  const el = document.querySelector('.chat-title')
  if (el && title) el.textContent = title
}

const RING_R = 7
const RING_C = 2 * Math.PI * RING_R
/** Croo summarizes older messages at this share of the window (COMPACT_AT in compact.ts). */
const COMPACT_SHARE = 0.8

/** A small ring under the message box that fills as the conversation uses up the model's context window. */
function contextRing(v: ChatView): HTMLElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 18 18')
  svg.setAttribute('width', '18')
  svg.setAttribute('height', '18')
  svg.innerHTML = `<circle class="ring-track" cx="9" cy="9" r="${RING_R}"/><circle class="ring-fill" cx="9" cy="9" r="${RING_R}" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}" transform="rotate(-90 9 9)"/>`
  const el = h('span', { class: 'context-ring no-drag', role: 'img' }, svg)
  queueMicrotask(() => paintRing(v))
  return h('span', { class: 'ring-wrap' }, h('span', { class: 'ring-pct', hidden: true }), el)
}

function paintRing(v: ChatView) {
  const el = document.querySelector<HTMLElement>('.composer-box .context-ring')
  const pctEl = document.querySelector<HTMLElement>('.composer-box .ring-pct')
  if (!el) return
  const c = v.context
  el.hidden = !c?.window || !c.used
  if (pctEl) pctEl.hidden = el.hidden
  if (!c?.window || !c.used) return
  const share = Math.min(c.used / c.window, 1)
  el.querySelector('.ring-fill')?.setAttribute('stroke-dashoffset', String(RING_C * (1 - share)))
  el.classList.toggle('warn', share >= COMPACT_SHARE - 0.15 && share < COMPACT_SHARE)
  el.classList.toggle('full', share >= COMPACT_SHARE)
  const pct = Math.round(share * 100)
  if (pctEl) pctEl.textContent = `${pct}%`
  el.title = `Context: ${fmtTokens(c.used)} of ${fmtTokens(c.window)} tokens (${pct}%). Older messages are summarized automatically at ${COMPACT_SHARE * 100}%.`
  el.setAttribute('aria-label', `Context ${pct}% full`)
}

/** Tokens and cost of the whole chat, branch and folder: the strip under the message box. */
function paintFoot() {
  if (!m) return
  const v = m.view
  const u = v.usage ?? { input: 0, output: 0 }
  const live = running(v) ? (v.streamed ?? 0) / 4 : 0
  const input = u.input + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0)
  const output = u.output + live
  const usage = m.foot.querySelector<HTMLElement>('.foot-usage')
  if (usage) {
    const profile = store.state.demo ? undefined : store.state.profiles.find((p) => p.active)
    const price = profile?.price
    const local = price?.source === 'local' || !!profile?.engine
    usage.hidden = input + output < 1
    usage.replaceChildren(
      h('span', { class: 'foot-in' }, icon('arrowUp', 11), fmtTokens(input)),
      h('span', { class: 'foot-out' }, icon('arrowDown', 11), `${live ? '~' : ''}${fmtTokens(output)}`),
      ...(price || local ? [h('span', { class: 'foot-cost' }, local ? '$0.00' : formatCost(costOf({ ...u, output }, price!)))] : []),
    )
    usage.dataset.tip = [
      `This chat: ${input.toLocaleString()} tokens in${u.cacheRead ? ` (${u.cacheRead.toLocaleString()} from cache)` : ''}, ${Math.round(output).toLocaleString()} out.`,
      local ? 'Runs on this Mac, so it costs nothing.' : price ? 'Cost is an estimate from list prices.' : 'No price is known for this model.',
    ].join(' ')
  }
  const branch = document.querySelector<HTMLElement>('.chat-head .head-branch')
  if (branch) {
    const st = gitStatusNow()
    branch.hidden = !st?.repo || !st.branch
    branch.querySelector('span')!.textContent = st?.branch ?? ''
  }
}

const toolName = (name: string) => (name.startsWith('mcp__') ? name.split('__').slice(2).join('__') : name)

/** The tools button's count follows the chat (Plan mode and MCP servers change it). */
function paintToolsBtn() {
  if (!m) return
  const { view, toolsBtn } = m
  void croo.listTools(view.id).then((list) => {
    if (m?.toolsBtn !== toolsBtn) return
    toolsBtn.querySelector('span')!.textContent = String(list.length)
    toolsBtn.dataset.tip = `${list.length} tools Croo can use here`
  })
}

/** What the agent can call in this chat, grouped by where it comes from, with how often this chat used each. */
async function toggleToolsMenu() {
  const existing = document.querySelector('.tools-menu')
  if (existing) return existing.remove()
  if (!m) return
  const { view, toolsBtn } = m
  const list: ToolInfo[] = await croo.listTools(view.id)
  if (m?.toolsBtn !== toolsBtn) return
  const used = new Map<string, number>()
  for (const it of view.items) if (it.kind === 'tool') used.set(it.name, (used.get(it.name) ?? 0) + 1)
  const groups = new Map<string, ToolInfo[]>()
  for (const t of list) groups.set(t.server ?? '', [...(groups.get(t.server ?? '') ?? []), t])
  const close = () => {
    menu.remove()
    document.removeEventListener('mousedown', outside, true)
    document.removeEventListener('keydown', esc, true)
  }
  const outside = (e: MouseEvent) => !menu.contains(e.target as Node) && !toolsBtn.contains(e.target as Node) && close()
  const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), close())
  const row = (t: ToolInfo) => {
    const n = used.get(t.name) ?? 0
    const ic = VERBS[t.name]?.[2] ?? (t.server ? 'plug' : 'wrench')
    return h('div', { class: `tool-item ${n ? 'used' : ''}`, title: t.description }, icon(ic, 13), h('span', { class: 'tool-item-text' }, h('b', null, toolName(t.name)), h('small', null, t.description)), n ? h('span', { class: 'tool-used', 'data-tip': `Used ${n} time${n === 1 ? '' : 's'} in this chat` }, `${n}×`) : null)
  }
  const plan = view.kind === 'code' && store.state.permissionMode === 'plan'
  const menu = h(
    'div',
    { class: 'tools-menu', role: 'dialog', 'aria-label': 'Tools' },
    h('div', { class: 'tools-menu-head' }, h('b', null, `${list.length} tools`), h('small', null, plan ? 'Plan mode: read-only tools only' : view.kind === 'chat' ? 'Chat mode' : 'Code mode')),
    h(
      'div',
      { class: 'tools-menu-list' },
      [...groups].flatMap(([server, tools]) => [h('div', { class: 'tools-menu-group' }, server ? `MCP · ${server}` : 'Built in'), ...tools.map(row)]),
    ),
  )
  toolsBtn.closest('.composer-box')?.append(menu)
  document.addEventListener('mousedown', outside, true)
  document.addEventListener('keydown', esc, true)
}

export function currentChat(): ChatView | null {
  return m?.view ?? null
}

/** Stop the turn that is running in the open chat (Esc). */
export function stopCurrent(): boolean {
  if (!m || !running(m.view) || m.view.status === 'waiting') return false
  void croo.stop(m.view.id)
  return true
}

interface Suggestion {
  icon: IconName
  title: string
  text: string
}

const CODE_SUGGESTIONS: Suggestion[] = [
  { icon: 'search', title: 'Explain this codebase', text: 'Give me a tour of this project: what it does, how it is laid out, and where I should start reading.' },
  { icon: 'wrench', title: 'Find and fix a bug', text: 'Look through this project for a real bug, explain what goes wrong, then fix it and add a test.' },
  { icon: 'check', title: 'Add missing tests', text: 'Find the most important code here that has no tests, and write good tests for it.' },
  { icon: 'map', title: 'Plan a change', text: 'Before changing anything, help me plan this: ' },
]
const CHAT_SUGGESTIONS: Suggestion[] = [
  { icon: 'globe', title: 'Weather this weekend', text: 'What will the weather be like in Lisbon this weekend?' },
  { icon: 'sparkle', title: 'Explain simply', text: 'Explain how HTTPS keeps a connection private, as if I were twelve.' },
  { icon: 'map', title: 'Plan a route', text: 'How long does it take to drive from Porto to Lisbon, and what is worth stopping for?' },
  { icon: 'pencil', title: 'Help me write', text: 'Help me write a short, friendly message to ' },
]

/** The empty-session screen goes away the moment the first message lands. */
function leaveWelcome() {
  if (!m) return
  m.hero?.remove()
  m.hero = null
  const chat = m.scroll.closest('.chat')
  chat?.classList.remove('empty')
  chat?.querySelector('.welcome-tips')?.remove()
}

export function showChat(view: ChatView, root: HTMLElement) {
  const state = store.state
  const folder = state.workspaces.find((w) => w.path === view.cwd)
  const title = allChats().find((c) => c.id === view.id)?.title ?? 'New session'
  const plain = view.kind === 'chat'
  if (!plain) loadSlashCommands(view.cwd)

  const thread = h('div', { class: 'thread' })
  const scroll = h('div', { class: 'scroll' }, thread)
  const jump = h('button', { class: 'jump', type: 'button', title: 'Scroll to latest', 'aria-label': 'Scroll to latest', onClick: () => scroll.scrollTo({ top: scroll.scrollHeight, behavior: 'smooth' }) }, icon('arrowDown', 15))
  const status = h('div', { class: 'status', role: 'status', 'aria-live': 'polite' })
  const where = folder?.name ?? 'this project'
  const input = h('textarea', { class: 'input-area', rows: 1, placeholder: plain ? 'Message Croo…' : `Ask Croo to build, fix or explain something in ${where}…`, spellcheck: 'true', 'aria-label': 'Message' })
  input.dataset.ph = input.placeholder
  const voice = voiceControls(input, (t) => setStatus(view, 'idle', '', t))
  voiceRefresh = voice.refresh
  const send = h('button', { class: 'send', type: 'button', onClick: () => (running(view) && !input.value.trim() && !view.attachments?.length ? void croo.stop(view.id) : void submit()) })
  const frog = new Frog(42)

  const mode = h('button', { class: 'mode no-drag', type: 'button', 'aria-haspopup': 'menu', onClick: () => toggleModeMenu() })
  const chip = h('button', { class: 'chip no-drag', type: 'button', 'aria-haspopup': 'dialog', onClick: () => openModelMenu(chip, box) })
  const effort = h('button', { class: 'effort no-drag', type: 'button', 'aria-haspopup': 'menu', onClick: () => toggleEffortMenu() })
  const toolsBtn = h('button', { class: 'tools-btn no-drag', type: 'button', 'aria-haspopup': 'dialog', onClick: () => void toggleToolsMenu() }, icon('wrench', 13), h('span', null, ''))
  const composerWrap = h('div', { class: 'composer-wrap' })
  const box = h('div', { class: 'composer-box' })
  const tray = h('div', { class: 'attach-tray', hidden: true })
  const queue = h('div', { class: 'queue', hidden: true })
  const tasks = h('div', { class: 'tasks', hidden: true })
  const foot = h(
    'div',
    { class: 'composer-foot' },
    plain || !folder ? null : instructionChip(folder.instructions, input),
    h('span', { class: 'foot-hint' }, h('kbd', null, getPref('sendKey') === 'mod' ? '⌘↵' : '↵'), ' send', h('i', null, '·'), h('kbd', null, getPref('sendKey') === 'mod' ? '↵' : '⇧↵'), ' new line', ...(plain ? [] : [h('i', null, '·'), h('kbd', null, '/'), ' commands', h('i', null, '·'), h('kbd', null, '@'), ' files'])),
    h('span', { class: 'push-right' }),
    h('span', { class: 'foot-usage', hidden: true }),
  )
  m = { view, els: new Map(), thread, scroll, status, input, send, frog, mode, chip, effort, tray, queue, tasks, foot, toolsBtn, hero: null, stick: true, groups: [], turns: [] }
  const mounted = m

  input.value = view.draft
  input.addEventListener('input', () => {
    view.draft = input.value
    autosize()
    syncSend()
    updateSlash()
    updateMention()
  })
  input.addEventListener('click', updateMention)
  input.addEventListener('paste', async (e) => {
    const files = [...(e.clipboardData?.files ?? [])]
    if (!files.length) return
    e.preventDefault()
    const r = await attachmentsFromFiles(files)
    await addAttachments(r.attachments, r.skipped)
  })
  input.addEventListener('keydown', (e) => {
    if (mention) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        mention.index = (mention.index + (e.key === 'ArrowDown' ? 1 : -1) + mention.items.length) % mention.items.length
        return paintMention()
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) return e.preventDefault(), insertMention(mention.index)
      if (e.key === 'Escape') return e.stopPropagation(), closeMention()
    }
    if (slash && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      slash.index = (slash.index + (e.key === 'ArrowDown' ? 1 : -1) + slash.items.length) % slash.items.length
      paintSlash()
    } else if (slash && (e.key === 'Tab' || (e.key === 'Enter' && !e.isComposing && input.value.trim() !== `/${slash.items[slash.index].name}`))) {
      e.preventDefault()
      pickSlash(slash.index)
    } else if (slashOpen() && e.key === 'Escape') {
      e.stopPropagation()
      closeSlash()
    } else if (e.key === 'Tab' && e.shiftKey) {
      if (plain) return
      e.preventDefault()
      cycleMode()
    } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      // With "Send with ⌘↵", a plain Return is a new line.
      if (getPref('sendKey') === 'mod' && !e.metaKey && !e.ctrlKey) return
      e.preventDefault()
      void submit()
    }
  })
  scroll.addEventListener('scroll', () => {
    mounted.stick = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80
    paintJump()
  })
  thread.addEventListener('click', (e) => {
    const runBtn = (e.target as HTMLElement).closest<HTMLElement>('.code-run')
    if (runBtn) {
      const block = runBtn.closest('.code')
      if (block) void runBlock(block, runBtn)
      return
    }
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.code-copy')
    if (!btn) return
    const text = btn.closest('.code')?.querySelector('code')?.textContent ?? ''
    void navigator.clipboard.writeText(text).then(() => {
      btn.textContent = 'Copied'
      setTimeout(() => (btn.textContent = 'Copy'), 1200)
    })
  })

  const empty = !view.items.length
  let tips: HTMLElement | null = null
  if (empty) {
    const fill = (s: Suggestion) => {
      input.value = s.text
      input.dispatchEvent(new Event('input'))
      input.focus()
      input.setSelectionRange(input.value.length, input.value.length)
    }
    const heroFrog = new Frog(84, 'idle', { intro: 'arrive' })
    // It watches you write.
    let away = 0
    input.addEventListener('input', () => {
      heroFrog.look([0, 1])
      clearTimeout(away)
      away = window.setTimeout(() => heroFrog.look(null), 1600)
    })
    const list = plain ? CHAT_SUGGESTIONS : folder && !folder.instructions.length ? [...CODE_SUGGESTIONS.slice(0, 3), { icon: 'file' as IconName, title: 'Write AGENTS.md', text: '/init' }] : CODE_SUGGESTIONS
    mounted.hero = h(
      'div',
      { class: 'hero' },
      heroFrog.el,
      h('h1', null, plain ? 'What’s on your mind?' : h('span', null, 'What should we build in ', h('b', null, where), '?')),
      h('p', { class: 'hero-sub' }, plain ? `“${SAYINGS[Math.floor(Math.random() * SAYINGS.length)]}”` : tildify(view.cwd, state.home)),
    )
    tips = h(
      'div',
      { class: 'welcome-tips' },
      list.map((s) => h('button', { class: 'tip-card', type: 'button', onClick: () => fill(s) }, icon(s.icon, 15), h('b', null, s.title), h('small', null, s.text === '/init' ? 'Study the project and write instructions Croo reads every turn' : s.text))),
    )
    thread.append(mounted.hero)
  }
  thread.append(status)
  for (const item of view.items) mount(item)
  // Every turn but one still running is over: fold its work away.
  for (const turn of mounted.turns) if (!(running(view) && turn === mounted.turns[mounted.turns.length - 1])) finishTurn(turn, false)
  restoreRuns(thread, view.id)

  const panelBtn = (cls: string, ic: IconName, tip: string, run: () => void) => h('button', { class: `icon-btn no-drag ${cls}`, type: 'button', title: tip, onClick: run }, icon(ic, 16))
  root.replaceChildren(
    h(
      'section',
      { class: `chat ${empty ? 'empty' : ''}` },
      h(
        'header',
        { class: 'chat-head drag' },
        h('button', { class: 'icon-btn no-drag show-when-hidden', type: 'button', title: 'Show sidebar (⌘B)', onClick: () => bus.command('toggleSidebar') }, icon('sidebar', 16)),
        h(
          'div',
          { class: 'head-left' },
          h('span', { class: 'chat-title' }, title),
          plain ? null : h('button', { class: 'head-crumb no-drag', type: 'button', 'data-tip': `${tildify(view.cwd, state.home)} · Files (⌘⇧E)`, onClick: () => bus.files() }, icon('folder', 13), h('span', null, folder?.name ?? tildify(view.cwd, state.home))),
          plain ? null : h('button', { class: 'head-crumb head-branch no-drag', type: 'button', hidden: true, 'data-tip': 'Review changes (⌘⇧G)', onClick: () => bus.changes() }, icon('branch', 13), h('span', null, '')),
        ),
        h('span', { class: 'push-right' }),
        ...(plain ? [] : [gitBar()]),
        h(
          'div',
          { class: 'head-tools' },
          ...(plain
            ? []
            : [
                panelBtn('btn-files', 'folder', 'Files (⌘⇧E)', () => bus.files()),
                panelBtn('btn-browser', 'globe', 'Browser (⌘⇧B)', () => bus.browser()),
                panelBtn('btn-term', 'terminal', 'Terminal (⌘J)', () => bus.terminal()),
              ]),
          panelBtn('btn-export', 'share', 'Export as Markdown', () => void exportCurrent()),
        ),
      ),
      h('div', { class: 'scroll-wrap' }, scroll, jump),
      composerWrap,
      tips,
    ),
  )
  const attach = h('button', { class: 'attach no-drag', type: 'button', title: 'Attach files or images', onClick: async () => { const r = await croo.pickAttachments(); await addAttachments(r.attachments, r.skipped) } }, icon('plus', 16))
  box.append(
    h(
      'div',
      { class: 'composer' },
      tray,
      input,
      voice.bar,
      h(
        'div',
        { class: 'composer-row' },
        attach,
        plain ? null : mode,
        toolsBtn,
        h('span', { class: 'push-right' }),
        h('div', { class: 'model-pick' }, chip, effort),
        contextRing(view),
        voice.mic,
        send,
      ),
    ),
    foot,
  )
  composerWrap.append(tasks, queue, box)
  bus.insert = (text) => {
    input.value = input.value ? `${input.value.replace(/\s*$/, ' ')}${text}` : text
    input.dispatchEvent(new Event('input'))
    input.focus()
  }
  paintStatus()
  paintQueue()
  paintTasks()
  paintFoot()
  refreshMode()
  paintTray()
  autosize()
  requestAnimationFrame(() => {
    scroll.scrollTop = scroll.scrollHeight
    input.focus()
  })
}

// ---------- permission mode ----------

const MODES: { id: PermissionMode; label: string; icon: IconName; desc: string }[] = [
  { id: 'manual', label: 'Manual', icon: 'shield', desc: 'Asks before every action, even reading a file.' },
  { id: 'auto', label: 'Auto', icon: 'shieldCheck', desc: 'Reads, edits in this folder and safe commands just run. Anything else asks.' },
  { id: 'plan', label: 'Plan', icon: 'map', desc: 'Looks around without changing anything, then asks you to approve a plan.' },
  { id: 'bypass', label: 'Bypass', icon: 'bolt', desc: 'Never asks. Every command runs immediately.' },
]

export function refreshMode() {
  if (!m) return
  paintToolsBtn()
  paintFoot()
  const cur = MODES.find((x) => x.id === store.state.permissionMode) ?? MODES[1]
  m.mode.className = `mode no-drag mode-${cur.id}`
  m.mode.dataset.tip = 'Permission mode'
  m.mode.dataset.key = '⇧Tab'
  m.mode.replaceChildren(icon(cur.icon, 14), h('span', null, cur.label), icon('chevronDown', 12))
  const { demo, profiles } = store.state
  const model = demo ? 'demo model' : (profiles.find((p) => p.active)?.model ?? 'no model')
  m.chip.dataset.tip = demo ? 'Switch model' : `${model} · Switch model`
  m.chip.replaceChildren(h('span', null, prettyModel(model)), icon('chevronDown', 11))

  // Effort only shows when the current model has such a setting.
  const levels = demo ? [] : (profiles.find((p) => p.active)?.efforts ?? [])
  m.effort.hidden = !levels.length
  if (levels.length) {
    const now = effectiveEffort(levels)
    m.effort.dataset.tip = 'Reasoning effort'
    m.effort.replaceChildren(h('span', null, EFFORT_LABEL[now]), icon('chevronDown', 11))
  }
}


const EFFORT_LABEL: Record<Effort, string> = { auto: 'Adaptive', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }
const EFFORT_DESC: Record<Effort, string> = {
  auto: 'Let the model decide how much to think.',
  low: 'Fastest. Little thinking.',
  medium: 'Balanced for everyday work.',
  high: 'Thinks carefully. Good for coding.',
  xhigh: 'Extra depth for hard problems.',
  max: 'Deepest and slowest.',
}

/** What will actually be sent: the chosen level, or the nearest one this model accepts. */
function effectiveEffort(levels: Effort[]): Effort {
  const want = store.state.effort
  return want === 'auto' ? 'auto' : (clampEffort(want, levels) ?? 'auto')
}

function toggleEffortMenu() {
  const existing = document.querySelector('.effort-menu')
  if (existing) return existing.remove()
  const levels = store.state.profiles.find((p) => p.active)?.efforts ?? []
  if (!levels.length || !m) return
  const now = effectiveEffort(levels)
  const close = () => {
    menu.remove()
    document.removeEventListener('mousedown', outside, true)
    document.removeEventListener('keydown', esc, true)
  }
  const outside = (e: MouseEvent) => !menu.contains(e.target as Node) && !m?.effort.contains(e.target as Node) && close()
  const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), close())
  const menu = h(
    'div',
    { class: 'effort-menu', role: 'menu' },
    (['auto', ...levels] as Effort[]).map((l) =>
      h(
        'button',
        { class: `mode-item ${l === now ? 'on' : ''}`, type: 'button', role: 'menuitemradio', onClick: () => (void croo.setEffort(l), close()) },
        h('span', { class: 'mode-text' }, h('b', null, EFFORT_LABEL[l]), h('small', null, EFFORT_DESC[l])),
        l === now ? icon('check', 15) : null,
      ),
    ),
  )
  m.mode.closest('.composer-box')?.append(menu)
  document.addEventListener('mousedown', outside, true)
  document.addEventListener('keydown', esc, true)
}

/** Which AGENTS.md / CLAUDE.md files Croo is reading here, or a nudge to create one. */
function instructionChip(files: string[], input: HTMLTextAreaElement): HTMLElement {
  if (files.length) {
    return h('span', { class: 'inst', 'data-tip': 'Croo reads these at the start of every turn', 'data-key': '' }, icon('file', 12), files.join(' · '))
  }
  return h('button', { class: 'inst none no-drag', type: 'button', 'data-tip': 'Have Croo study the project and write AGENTS.md', onClick: () => (input.value = '/init', input.dispatchEvent(new Event('input')), input.focus()) }, icon('file', 12), '/init')
}

// ---------- slash commands ----------

/** Built-in and custom commands per folder, loaded when a chat opens. */
const commandCache = new Map<string, SlashCommand[]>()
let slash: { items: SlashCommand[]; index: number } | null = null

export function loadSlashCommands(cwd: string) {
  void croo.listCommands(cwd).then((list) => commandCache.set(cwd, list))
}

const slashOpen = () => !!slash
function closeSlash() {
  slash = null
  document.querySelector('.slash-menu')?.remove()
}

function updateSlash() {
  if (!m || m.view.kind === 'chat') return
  const typed = /^\/([\w-]*)$/.exec(m.input.value)
  const items = typed ? (commandCache.get(m.view.cwd) ?? []).filter((c) => c.name.startsWith(typed[1])) : []
  if (!items.length) return closeSlash()
  const keep = slash?.items[slash.index]?.name
  slash = { items, index: Math.max(0, items.findIndex((c) => c.name === keep)) }
  paintSlash()
}

function paintSlash() {
  if (!m || !slash) return
  const s = slash
  document.querySelector('.slash-menu')?.remove()
  m.mode.closest('.composer-box')?.append(
    h(
      'div',
      { class: 'slash-menu', role: 'listbox' },
      s.items.map((c, i) =>
        h(
          'button',
          { class: `slash-item ${i === s.index ? 'on' : ''}`, type: 'button', role: 'option', onMousedown: (e: Event) => e.preventDefault(), onClick: () => pickSlash(i) },
          h('b', null, `/${c.name}`),
          h('span', null, c.description, c.argumentHint ? h('small', null, ` ${c.argumentHint}`) : null),
          c.source !== 'builtin' ? h('small', { class: 'slash-src' }, c.source === 'project' ? 'project' : 'yours') : null,
          i === s.index ? h('kbd', null, '⇥') : null,
        ),
      ),
    ),
  )
  document.querySelector('.slash-item.on')?.scrollIntoView({ block: 'nearest' })
}

function pickSlash(i: number) {
  if (!m || !slash) return
  m.input.value = `/${slash.items[i].name} `
  closeSlash()
  m.input.dispatchEvent(new Event('input'))
  m.input.focus()
}

function cycleMode() {
  const i = MODES.findIndex((x) => x.id === store.state.permissionMode)
  void croo.setMode(MODES[(i + 1) % MODES.length].id)
}

function toggleModeMenu() {
  const existing = document.querySelector('.mode-menu')
  if (existing) return existing.remove()
  const close = () => {
    menu.remove()
    document.removeEventListener('mousedown', outside, true)
    document.removeEventListener('keydown', esc, true)
  }
  const outside = (e: MouseEvent) => !menu.contains(e.target as Node) && !m?.mode.contains(e.target as Node) && close()
  const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), close())
  const menu = h(
    'div',
    { class: 'mode-menu', role: 'menu' },
    MODES.map((x) =>
      h(
        'button',
        { class: `mode-item mode-${x.id} ${x.id === store.state.permissionMode ? 'on' : ''}`, type: 'button', role: 'menuitemradio', onClick: () => (void croo.setMode(x.id), close()) },
        icon(x.icon, 16),
        h('span', { class: 'mode-text' }, h('b', null, x.label), h('small', null, x.desc)),
        x.id === store.state.permissionMode ? icon('check', 15) : null,
      ),
    ),
  )
  m?.mode.closest('.composer-box')?.append(menu)
  document.addEventListener('mousedown', outside, true)
  document.addEventListener('keydown', esc, true)
}

/** ⌘↵ allows and Esc denies whatever the chat is waiting on. */
export function answerPending(a: 'y' | 'n'): boolean {
  const item = m?.view.items.find((i) => i.kind === 'confirm')
  if (!m || item?.kind !== 'confirm') return false
  void croo.answer(m.view.id, item.id, a)
  remove(item)
  if (a === 'y') setStatus(m.view, 'working', `${verb(item.name, true)} ${item.summary}`, undefined, frogDoing(item.name))
  else setStatus(m.view, 'thinking')
  return true
}
