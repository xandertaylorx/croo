import type { FrogState } from '../frog/brain.js'
import type { AppState, Attachment, ChatKind, Command, CrooApi, Item, TokenCount, UpdateProgress } from '../shared/ipc.js'

declare global {
  interface Window {
    croo: CrooApi
  }
}

export const croo = window.croo

export type ChatStatus = 'idle' | 'thinking' | 'working' | 'waiting'

export interface ChatView {
  id: string
  kind: ChatKind
  cwd: string
  items: Item[]
  status: ChatStatus
  label: string
  /** What the frog acts out while a tool runs. */
  doing?: FrogState
  /** Quiet line after a turn, like "Done in 3.2s". */
  note?: string
  draft: string
  /** When the current turn began, and what it has used so far. */
  t0?: number
  tokens?: { input: number; output: number; cacheRead?: number; cacheWrite?: number }
  /** Characters streamed since the last usage report, to estimate output while it is still arriving. */
  streamed?: number
  /** Files and images waiting in the message box. */
  attachments?: Attachment[]
  /** Every token the chat has used, for the totals under the message box. */
  usage?: TokenCount
  /** How full the model's context was after the last request, for the ring under the message box. */
  context?: { used: number; window: number }
  /** The pinned task list: opened or closed by hand (undefined follows the list), and a finished list the user hid. */
  tasksOpen?: boolean
  tasksDismissed?: string
  /** Turns (0-based typed messages) whose file changes Croo can restore. */
  checkpoints?: number[]
  /** Messages typed while the agent was busy; each is sent when the one before it finishes. */
  queue?: { text: string; atts: Attachment[] }[]
}

export const store = {
  state: null as unknown as AppState,
  /** Chat mode (plain conversations) or Code mode (folders and the agent). */
  mode: 'code' as ChatKind,
  active: null as string | null,
  views: new Map<string, ChatView>(),
}

/** Late-bound render hooks, so views can ask each other to redraw without import cycles. */
export const bus = {
  sidebar: () => {},
  main: () => {},
  openChat: async (_id: string) => {},
  newChat: async (_cwd: string, _kind: ChatKind) => {},
  settings: () => {},
  command: (_c: Command) => {},
  mode: (_kind: ChatKind) => {},
  terminal: () => {},
  files: () => {},
  browser: () => {},
  git: () => {},
  /** Open the Changes panel (not toggle), optionally on the card that connects a remote. */
  changes: (_opts?: { publish?: boolean }) => {},
  /** Look at the repository again. */
  gitRefresh: async () => {},
  /** Insert text into the open composer, e.g. a file mention. */
  insert: (_text: string) => {},
}

export const remember = {
  get(key: string): string | null {
    try {
      return localStorage.getItem('croo.' + key)
    } catch {
      return null
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem('croo.' + key, value)
    } catch {}
  },
}

/** Fonts for the app text, all already on the machine. The first is the default and leaves the stylesheet's stack alone. */
export const FONTS: { id: string; label: string; stack?: string }[] = [
  { id: 'default', label: 'Default' },
  { id: 'rounded', label: 'Rounded', stack: "ui-rounded, 'SF Pro Rounded', 'Hiragino Maru Gothic ProN', 'Nunito', system-ui, sans-serif" },
  { id: 'humanist', label: 'Humanist', stack: "'Avenir Next', Avenir, Seravek, 'Gill Sans', 'Segoe UI', Optima, sans-serif" },
  { id: 'serif', label: 'Serif', stack: "ui-serif, 'New York', Charter, 'Iowan Old Style', Georgia, 'Times New Roman', serif" },
  { id: 'mono', label: 'Mono', stack: "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace" },
]
export function applyFont(id: string) {
  const f = FONTS.find((x) => x.id === id)
  if (f?.stack) document.documentElement.style.setProperty('--font', f.stack)
  else document.documentElement.style.removeProperty('--font')
  remember.set('font', f?.id ?? 'default')
}
applyFont(remember.get('font') ?? 'default')

/** Colour palettes. Each one has a light and a dark side; "default" is Croo's own neutral greys with the frog green. */
export const PALETTES: { id: string; label: string; note: string; swatch: [string, string, string, string] }[] = [
  { id: 'default', label: 'Croo', note: 'Neutral greys and frog green', swatch: ['#fbfbfa', '#1c1c1a', '#2a9a58', '#f3f3f1'] },
  { id: 'crooli', label: 'Crooli', note: 'Ivory, ink and lapis, from crooli.com', swatch: ['#f6f4ee', '#1b1714', '#3e5ba9', '#d59a76'] },
]
export const MODES: { id: 'system' | 'light' | 'dark'; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
]
export function applyPalette(id: string) {
  const p = PALETTES.find((x) => x.id === id) ?? PALETTES[0]
  if (p.id === 'default') delete document.documentElement.dataset.palette
  else document.documentElement.dataset.palette = p.id
  remember.set('palette', p.id)
}
export function applyMode(id: string) {
  const m = MODES.find((x) => x.id === id) ?? MODES[0]
  void croo.setThemeMode(m.id)
  remember.set('theme', m.id)
}
/** The theme used to share the "mode" key with Code/Chat, which overwrote it; read it from there once. */
const savedTheme = () => remember.get('theme') ?? (['system', 'light', 'dark'].includes(remember.get('mode') ?? '') ? remember.get('mode')! : 'system')
applyPalette(remember.get('palette') ?? 'default')
applyMode(savedTheme())
export const currentTheme = () => remember.get('theme') ?? 'system'

/**
 * Small preferences that live on this Mac only. Each has a default that suits most people; Settings lists the
 * options and "Reset" puts them all back.
 */
export interface PrefDef {
  label: string
  options: { id: string; label: string; color?: string }[]
  default: string
  apply(id: string): void
}
const root = () => document.documentElement
const setData = (name: string, id: string, def: string) => (id === def ? delete root().dataset[name] : (root().dataset[name] = id))
export const PREFS = {
  accent: {
    label: 'Accent colour',
    options: [
      { id: 'frog', label: 'Frog', color: '#1f9d55' },
      { id: 'blue', label: 'Blue', color: '#2f6fdb' },
      { id: 'violet', label: 'Violet', color: '#7c5cdb' },
      { id: 'orange', label: 'Orange', color: '#dd7419' },
      { id: 'pink', label: 'Pink', color: '#d6457e' },
      { id: 'graphite', label: 'Graphite', color: '#55554f' },
    ],
    default: 'frog',
    apply: (id: string) => setData('accent', id, 'frog'),
  },
  textSize: {
    label: 'Text size',
    options: [{ id: 'small', label: 'Small' }, { id: 'default', label: 'Default' }, { id: 'large', label: 'Large' }, { id: 'larger', label: 'Larger' }],
    default: 'default',
    apply: (id: string) => {
      const z = { small: 0.92, large: 1.08, larger: 1.16 }[id]
      z ? (root().style.zoom = String(z)) : root().style.removeProperty('zoom')
    },
  },
  density: {
    label: 'Density',
    options: [{ id: 'compact', label: 'Compact' }, { id: 'default', label: 'Comfortable' }, { id: 'roomy', label: 'Roomy' }],
    default: 'default',
    apply: (id: string) => setData('density', id, 'default'),
  },
  width: {
    label: 'Conversation width',
    options: [{ id: 'narrow', label: 'Narrow' }, { id: 'default', label: 'Default' }, { id: 'wide', label: 'Wide' }, { id: 'full', label: 'Full' }],
    default: 'default',
    apply: (id: string) => {
      const w = { narrow: '660px', wide: '940px', full: '100%' }[id]
      w ? root().style.setProperty('--col', w) : root().style.removeProperty('--col')
    },
  },
  sendKey: {
    label: 'Send with',
    options: [{ id: 'enter', label: '↵ Return' }, { id: 'mod', label: '⌘ ↵' }],
    default: 'enter',
    apply: () => {},
  },
  thinking: {
    label: 'Thinking',
    options: [{ id: 'collapsed', label: 'Collapsed' }, { id: 'expanded', label: 'Expanded' }],
    default: 'collapsed',
    apply: (id: string) => setData('thinking', id, 'collapsed'),
  },
} satisfies Record<string, PrefDef>
export type PrefKey = keyof typeof PREFS

export function getPref(key: PrefKey): string {
  const v = remember.get(`pref.${key}`)
  return PREFS[key].options.some((o) => o.id === v) ? v! : PREFS[key].default
}
export function setPref(key: PrefKey, id: string) {
  remember.set(`pref.${key}`, id)
  PREFS[key].apply(id)
  prefListeners.forEach((f) => f(key))
}
const prefListeners = new Set<(key: PrefKey) => void>()
export const onPref = (f: (key: PrefKey) => void) => prefListeners.add(f)
for (const k of Object.keys(PREFS) as PrefKey[]) PREFS[k].apply(getPref(k))

/** Everything on the Appearance page back to how Croo ships. */
export function resetAppearance() {
  for (const k of Object.keys(PREFS) as PrefKey[]) if (k !== 'sendKey') setPref(k, PREFS[k].default)
  applyPalette('default')
  applyFont('default')
  applyMode('system')
}

/** Where an in-app update is, for the sidebar banner and Settings → About. Null when none is running. */
export let updateProgress: { text: string; fraction?: number } | null = null
const updateListeners = new Set<() => void>()
/** Called on every progress step; returns a function that stops listening. */
export function onUpdateProgress(cb: () => void): () => void {
  updateListeners.add(cb)
  return () => updateListeners.delete(cb)
}
const mb = (n: number) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0)
function setUpdateProgress(p: typeof updateProgress) {
  updateProgress = p
  for (const cb of updateListeners) cb()
}
croo.onUpdateProgress((p: UpdateProgress) => {
  if (p.phase === 'install') return setUpdateProgress({ text: 'Installing, Croo will restart…', fraction: 1 })
  const fraction = p.total ? Math.min(1, p.received / p.total) : undefined
  setUpdateProgress({
    text: fraction === undefined ? `Downloading… ${mb(p.received)} MB` : `Downloading… ${Math.floor(fraction * 100)}% · ${mb(p.received)} of ${mb(p.total!)} MB`,
    fraction,
  })
})

/** Download the update, swap it in and relaunch. Returns an error message if it could not. */
export async function installUpdate(): Promise<string | undefined> {
  setUpdateProgress({ text: 'Starting download…', fraction: 0 })
  const r = await croo.installUpdate()
  // On success the app is about to quit; anything else (an error, or the download page opened instead) ends here.
  if (!r.ok || updateProgress?.fraction !== 1) setUpdateProgress(null)
  return r.ok ? undefined : r.error
}
