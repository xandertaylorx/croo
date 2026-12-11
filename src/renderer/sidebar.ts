import type { ChatInfo, WorkspaceInfo } from '../shared/ipc.js'
import { h, icon } from './dom.js'
import { ago, dayGroup } from './format.js'
import { bus, croo, installUpdate, onUpdateProgress, remember, store, updateProgress } from './store.js'

/**
 * The sidebar, in the spirit of Claude Code, Codex and Copilot: a big "New session" button, search, then your
 * sessions. In Code mode they hang under their project; in Chat mode they are grouped by day. Each row says at a
 * glance whether it is working, waiting for you, or how long ago you last touched it.
 */

const collapsed = new Set<string>(JSON.parse(remember.get('collapsed') ?? '[]'))

function toggle(path: string) {
  collapsed.has(path) ? collapsed.delete(path) : collapsed.add(path)
  remember.set('collapsed', JSON.stringify([...collapsed]))
  renderSidebar()
}

const onEnter = (fn: () => void) => (e: KeyboardEvent) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) (e.preventDefault(), fn())
}

/** Working, waiting on you, or idle with the time since it changed. */
function chatState(c: ChatInfo): HTMLElement {
  const status = store.views.get(c.id)?.status
  if (status === 'waiting') return h('span', { class: 'sb-state waiting', title: 'Waiting for you' }, h('i'))
  if (c.running || (status && status !== 'idle')) return h('span', { class: 'sb-state running', title: 'Working' }, h('span', { class: 'spinner' }))
  return h('span', { class: 'sb-time' }, ago(c.updatedAt))
}

function chatRow(c: ChatInfo): HTMLElement {
  let armed = false
  const del = h(
    'button',
    {
      class: 'sb-del no-drag',
      type: 'button',
      title: 'Delete',
      onClick: (e: Event) => {
        e.stopPropagation()
        if (!armed) {
          armed = true
          del.classList.add('armed')
          del.replaceChildren('Delete?')
          return
        }
        void croo.deleteChat(c.id)
      },
    },
    icon('trash', 13),
  )
  const open = () => void bus.openChat(c.id)
  const row = h(
    'div',
    { class: `sb-chat no-drag ${store.active === c.id ? 'active' : ''}`, role: 'button', tabindex: 0, 'aria-current': store.active === c.id ? 'page' : null, onClick: open, onKeydown: onEnter(open) },
    h('span', { class: 'sb-chat-title' }, c.title),
    chatState(c),
    del,
  )
  row.addEventListener('mouseleave', () => {
    if (!armed) return
    armed = false
    del.classList.remove('armed')
    del.replaceChildren(icon('trash', 13))
  })
  return row
}

/** A small round update button. It widens on hover to say what it does, and while updating shows the percent. */
function updateBanner(): HTMLElement | null {
  const u = store.state.update
  if (!u || remember.get('dismissedUpdate') === u.version) return null
  const label = h('span', { class: 'update-label' }, 'Update')
  const ring = h('span', { class: 'update-ring' }, icon('download', 14))
  const main = h('button', { class: 'update-main no-drag', type: 'button', 'aria-label': `Update Croo to ${u.version}`, onClick: async () => {
    const err = await installUpdate()
    if (err) label.textContent = err
  } }, ring, label)
  const dismiss = h('button', { class: 'update-x no-drag', type: 'button', title: 'Not now', 'aria-label': 'Dismiss update', onClick: () => (remember.set('dismissedUpdate', u.version), renderSidebar()) }, icon('x', 11))
  const notes = u.notes ? u.notes.split('\n').filter(Boolean).slice(0, 3).join(' · ').slice(0, 160) : ''
  const banner = h('div', { class: 'update', 'data-tip': `Croo ${u.version} is out${notes ? `: ${notes}` : ''}` }, main, dismiss)
  // The sidebar is rebuilt often, so the button paints from the shared progress rather than keeping its own.
  const paint = () => {
    const p = updateProgress
    banner.classList.toggle('busy', !!p)
    main.toggleAttribute('disabled', !!p)
    if (!p) {
      label.textContent = u.zip ? `Update to ${u.version}` : `Download ${u.version}`
      ring.style.removeProperty('--p')
      ring.classList.remove('indeterminate')
      return
    }
    const done = p.fraction === 1
    label.textContent = done ? 'Restarting…' : p.fraction === undefined ? 'Updating…' : `Updating ${Math.floor(p.fraction * 100)}%`
    ring.style.setProperty('--p', `${(p.fraction ?? 0) * 100}%`)
    ring.classList.toggle('indeterminate', p.fraction === undefined)
  }
  paint()
  const stop = onUpdateProgress(() => (banner.isConnected ? paint() : stop()))
  return banner
}

/** Code and Chat as two labelled tabs, so it is clear which world you are in. */
function modeTabs(): HTMLElement {
  const tab = (kind: 'code' | 'chat', label: string, key: string) =>
    h(
      'button',
      { class: `sb-tab no-drag ${store.mode === kind ? 'on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(store.mode === kind), title: `${label} (${key})`, onClick: () => bus.mode(kind) },
      icon(kind === 'chat' ? 'message' : 'code', 14),
      h('span', null, label),
    )
  return h('div', { class: 'sb-tabs', role: 'tablist', 'aria-label': 'Mode' }, tab('code', 'Code', '⌘2'), tab('chat', 'Chat', '⌘1'))
}

function project(w: WorkspaceInfo): HTMLElement {
  const open = !collapsed.has(w.path)
  const flip = () => toggle(w.path)
  const live = w.chats.some((c) => c.running)
  return h(
    'section',
    { class: `sb-project ${open ? 'open' : ''}` },
    h(
      'div',
      { class: 'sb-project-head no-drag', role: 'button', tabindex: 0, 'aria-expanded': String(open), title: w.path, onClick: flip, onKeydown: onEnter(flip) },
      h('span', { class: 'sb-caret' }, icon('chevron', 11)),
      h('span', { class: 'sb-project-name' }, w.name),
      !open && live ? h('span', { class: 'sb-state running' }, h('span', { class: 'spinner' })) : null,
      !open && !live && w.chats.length ? h('span', { class: 'sb-count' }, String(w.chats.length)) : null,
      h('span', { class: 'sb-project-actions' },
        h('button', { class: 'sb-mini no-drag', type: 'button', title: 'Remove project from sidebar', onClick: (e: Event) => (e.stopPropagation(), void croo.removeWorkspace(w.path)) }, icon('x', 12)),
        h('button', { class: 'sb-mini no-drag', type: 'button', title: `New session in ${w.name}`, disabled: w.missing, onClick: (e: Event) => (e.stopPropagation(), void bus.newChat(w.path, 'code')) }, icon('plus', 13)),
      ),
    ),
    open
      ? h(
          'div',
          { class: 'sb-project-chats' },
          w.missing ? h('div', { class: 'sb-empty' }, 'Folder not found') : null,
          w.chats.map(chatRow),
          !w.missing && !w.chats.length ? h('button', { class: 'sb-empty link no-drag', type: 'button', onClick: () => void bus.newChat(w.path, 'code') }, 'Start a session') : null,
        )
      : null,
  )
}

function chatList(): HTMLElement[] {
  const chats = [...store.state.chats].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  if (!chats.length) return [h('div', { class: 'sb-empty pad' }, 'No chats yet. Say hi.')]
  const out: HTMLElement[] = []
  let last = ''
  for (const c of chats) {
    const g = dayGroup(c.updatedAt)
    if (g !== last) (out.push(h('div', { class: 'sb-label' }, g)), (last = g))
    out.push(chatRow(c))
  }
  return out
}

export function renderSidebar() {
  const root = document.getElementById('sidebar')!
  const scrollTop = root.querySelector<HTMLElement>('.sb-list')?.scrollTop ?? 0
  const { workspaces } = store.state
  const code = store.mode === 'code'
  const newLabel = code ? 'New session' : 'New chat'

  const list = h(
    'nav',
    { class: 'sb-list', 'aria-label': code ? 'Projects' : 'Chats' },
    ...(code
      ? [
          h('div', { class: 'sb-label' }, h('span', null, 'Projects'), h('button', { class: 'sb-mini show no-drag', type: 'button', title: 'Add a project folder (⌘O)', onClick: () => void croo.addWorkspace() }, icon('plus', 13))),
          ...(workspaces.length
            ? workspaces.map(project)
            : [h('button', { class: 'sb-add no-drag', type: 'button', onClick: () => void croo.addWorkspace() }, icon('folder', 15), h('span', null, h('b', null, 'Add a project'), h('small', null, 'Pick a folder to work in')))]),
        ]
      : chatList()),
  )

  root.replaceChildren(
    h(
      'div',
      { class: 'sb-top drag' },
      h('span', { class: 'push-right' }),
      h('button', { class: 'icon-btn no-drag', type: 'button', title: 'Hide sidebar (⌘B)', onClick: () => bus.command('toggleSidebar') }, icon('sidebar', 16)),
    ),
    h(
      'div',
      { class: 'sb-head' },
      modeTabs(),
      h(
        'button',
        { class: 'sb-new no-drag', type: 'button', onClick: () => bus.command('newChat') },
        icon('pencil', 15),
        h('span', null, newLabel),
        h('kbd', null, '⌘N'),
      ),
      h('button', { class: 'sb-search no-drag', type: 'button', onClick: () => bus.command('search') }, icon('search', 15), h('span', null, 'Search'), h('kbd', null, '⌘K')),
    ),
    list,
    ...[updateBanner()].filter((x): x is HTMLElement => !!x),
    h(
      'div',
      { class: 'sb-foot' },
      h(
        'button',
        { class: 'sb-me no-drag', type: 'button', title: 'Settings (⌘,)', onClick: () => bus.settings() },
        store.state.avatar ? h('img', { class: 'avatar', src: store.state.avatar, alt: '' }) : h('span', { class: 'avatar blank' }, (store.state.userName || 'U').trim().slice(0, 1).toUpperCase()),
        h('span', { class: 'sb-me-name' }, store.state.userName || 'You'),
        icon('gear', 16),
      ),
    ),
  )
  list.scrollTop = scrollTop
}

// Relative times drift: refresh them now and then.
setInterval(() => document.getElementById('sidebar')?.isConnected && store.state && renderSidebar(), 60_000)
