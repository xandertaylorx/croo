import { PRESETS, type Preset } from '../providers/presets.js'
import { SUBSCRIPTIONS } from '../subscriptions/info.js'
import { APP_ICONS } from '../appicon.js'
import { h, icon } from './dom.js'
import { Frog } from './frog.js'
import type { AppState, McpServerInfo, PermissionMode } from '../shared/ipc.js'
import type { Effort } from '../effort.js'
import { modelList } from './models.js'
import type { IconName } from './dom.js'
import { applyFont, applyMode, applyPalette, croo, currentTheme, FONTS, getPref, installUpdate, MODES, onUpdateProgress, PALETTES, PREFS, remember, resetAppearance, setPref, store, updateProgress, type PrefKey } from './store.js'
import { prettyModel } from './format.js'

type Choice = Preset | 'custom'

const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`
/** Download a model that Croo runs itself, on this Mac, with no account or key. */
const localCardList = () =>
  store.state.localModels.map((l) => {
      const action =
        l.status === 'ready'
          ? l.active
            ? h('span', { class: 'pill' }, 'Active')
            : h('button', { class: 'btn small primary', type: 'button', onClick: () => void croo.useLocal(l.id) }, 'Use')
          : l.status === 'downloading'
            ? h('button', { class: 'btn small', type: 'button', onClick: () => void croo.cancelLocal(l.id) }, 'Pause')
            : h('button', { class: 'btn small primary', type: 'button', disabled: !store.state.engine, onClick: () => void croo.downloadLocal(l.id) }, l.progress ? 'Resume' : `Download · ${gb(l.bytes)}`)
      return h(
        'div',
        { class: `pcard local ${l.active ? 'active' : ''}` },
        h('div', { class: 'pcard-top' }, h('div', { class: 'pcard-id' }, h('span', { class: 'pcard-name' }, l.name, h('span', { class: 'pill soft' }, 'On this Mac')), h('span', { class: 'pcard-host' }, 'Free, private, works offline. Saved in Croo’s data folder, so app updates never remove it.')), h('span', { class: 'push-right' }), action, l.status === 'ready' ? h('button', { class: 'icon-btn small danger', type: 'button', title: 'Delete the downloaded model', onClick: () => void croo.deleteLocal(l.id) }, icon('trash', 14)) : null),
        h('p', { class: 'muted' }, l.blurb, l.fits ? '' : ' This Mac may not have enough memory for it.'),
        l.status === 'downloading' ? h('div', { class: 'meter' }, h('div', { class: 'meter-fill', style: `width:${Math.round(l.progress * 100)}%` }), h('small', null, `${gb(l.progress * l.bytes)} of ${gb(l.bytes)}`)) : null,
        l.error ? h('p', { class: 'form-error' }, l.error) : null,
        !store.state.engine ? h('p', { class: 'form-error' }, 'The local engine is not part of this build. Run npm run engine, then restart.') : null,
      )
    })

/** The model-download cards; kept live while a download runs, even on the first-run screen. */
export function localCards(): HTMLElement {
  const el = h('div', { class: 'local-cards' })
  el.replaceChildren(...localCardList())
  return el
}

export function refreshLocalCards() {
  document.querySelectorAll('.local-cards').forEach((el) => el.replaceChildren(...localCardList()))
}

/** Pick a provider, paste a key. Used on first run and from Settings. */
function providerSetup(done: () => void, cancel?: () => void, start?: Preset): HTMLElement {
  const root = h('div', { class: 'setup' })

  const pick = () => {
    root.replaceChildren(
      h(
        'div',
        { class: 'provider-grid' },
        PRESETS.map((p) => h('button', { class: 'provider', type: 'button', onClick: () => (p.subscription ? subscription(p) : form(p)) }, h('span', null, p.label.replace(/ \(.*\)/, '')), p.subscription ? h('small', null, 'no key') : p.noKey ? h('small', null, 'local') : null)),
        h('button', { class: 'provider', type: 'button', onClick: () => form('custom') }, h('span', null, 'Other…'), h('small', null, 'any OpenAI-compatible URL')),
      ),
      ...(cancel ? [h('div', { class: 'setup-actions' }, h('button', { class: 'btn ghost', type: 'button', onClick: cancel }, 'Cancel'))] : []),
    )
  }

  /** Sign in with a subscription: the CLI you already use runs the agent, so there is nothing to paste. */
  const subscription = (p: Preset) => {
    const info = SUBSCRIPTIONS[p.type as 'claude-code' | 'codex']
    const status = h('p', { class: 'sub-status' }, h('span', { class: 'spinner' }), 'Checking…')
    const error = h('p', { class: 'form-error', role: 'alert' })
    const go = h('button', { class: 'btn primary', type: 'submit', disabled: true }, 'Use my subscription')
    const refresh = async () => {
      const st = (await croo.subscriptionStatus()).find((x) => x.id === p.type)
      const ok = !!st?.signedIn
      status.className = `sub-status ${ok ? 'ok' : 'bad'}`
      status.replaceChildren(icon(ok ? 'check' : 'x', 14), h('span', null, ok ? `${info.binary}${st?.version ? ` ${st.version}` : ''} is installed and signed in${st?.account ? ` (${st.account})` : ''}.` : (st?.problem ?? 'Could not check.')))
      go.disabled = !ok
    }
    void refresh()
    root.replaceChildren(
      h(
        'form',
        {
          class: 'setup-form',
          onSubmit: async (e: Event) => {
            e.preventDefault()
            go.disabled = true
            go.textContent = 'Connecting…'
            const res = await croo.addProfile({ presetId: p.id })
            if (res.ok) return done()
            error.textContent = res.error
            go.disabled = false
            go.textContent = 'Use my subscription'
          },
        },
        h('div', { class: 'setup-title' }, info.label),
        h('small', null, `Runs the ${info.binary} command with your ${info.plan} plan. No API key: usage counts against your plan, and Croo never sees your login.`),
        status,
        error,
        h('div', { class: 'setup-actions' }, h('button', { class: 'btn ghost', type: 'button', onClick: start && cancel ? cancel : pick }, 'Back'), h('button', { class: 'btn ghost', type: 'button', onClick: () => void refresh() }, 'Check again'), go),
      ),
    )
  }

  const form = (choice: Choice) => {
    const custom = choice === 'custom'
    const needsKey = custom || !(choice as Preset).noKey
    const url = h('input', { class: 'input', placeholder: 'https://api.example.com/v1', spellcheck: 'false', autocapitalize: 'off' })
    const model = h('input', { class: 'input', placeholder: custom ? 'Model name' : (choice as Preset).model, spellcheck: 'false', autocapitalize: 'off' })
    const key = h('input', { class: 'input', type: 'password', placeholder: custom ? 'API key (optional for local servers)' : 'Paste your API key', spellcheck: 'false', autocomplete: 'off' })
    const error = h('p', { class: 'form-error', role: 'alert' })
    const go = h('button', { class: 'btn primary', type: 'submit' }, needsKey ? 'Connect' : 'Use local model')

    const submit = async (e: Event) => {
      e.preventDefault()
      error.textContent = ''
      go.disabled = true
      go.textContent = 'Checking…'
      const res = await croo.addProfile({
        presetId: custom ? undefined : (choice as Preset).id,
        baseUrl: url.value,
        model: model.value,
        apiKey: key.value,
      })
      if (res.ok) return done()
      error.textContent = res.error
      go.disabled = false
      go.textContent = needsKey ? 'Connect' : 'Use local model'
    }

    root.replaceChildren(
      h(
        'form',
        { class: 'setup-form', onSubmit: submit },
        h('div', { class: 'setup-title' }, custom ? 'Any OpenAI-compatible API' : (choice as Preset).label),
        custom ? h('label', null, h('span', null, 'Base URL'), url) : null,
        needsKey ? h('label', null, h('span', null, 'API key'), key, h('small', null, 'Stored only on this Mac, in ~/.config/croo. Sent only to this provider.')) : h('small', null, `Talks to ${(choice as Preset).baseUrl} on your machine. Make sure it is running.`),
        h('label', null, h('span', null, 'Model'), model, custom ? null : h('small', null, 'Leave blank to use the default.')),
        error,
        h('div', { class: 'setup-actions' }, h('button', { class: 'btn ghost', type: 'button', onClick: pick }, 'Back'), go),
      ),
    )
    ;(custom ? url : needsKey ? key : model).focus()
  }

  if (start) start.subscription ? subscription(start) : form(start)
  else pick()
  return root
}

/** Shown in the main pane until a provider is set up. */
export function renderOnboarding(root: HTMLElement) {
  root.replaceChildren(
    h(
      'section',
      { class: 'onboarding' },
      h('div', { class: 'chat-head drag' }),
      h(
        'div',
        { class: 'onboarding-body' },
        new Frog(168, 'idle', { intro: 'arrive' }).el,
        h('h1', null, 'Welcome to Croo'),
        h('p', { class: 'lede' }, 'A small coding agent with a frog in it. Bring your own API key, a Claude or ChatGPT subscription, or a local model. No account, no telemetry.'),
        store.state.configError ? h('p', { class: 'form-error' }, store.state.configError) : null,
        h('div', { class: 'hero-local' }, h('h2', null, 'Start free, on this Mac'), localCards()),
        h('p', { class: 'or-line' }, 'or connect a provider'),
        providerSetup(() => {}),
        h('button', { class: 'link', type: 'button', onClick: () => void croo.startDemo() }, 'Just look around (demo, no key)'),
      ),
    ),
  )
}

// ---------- settings ----------
//
// A full page, like the settings of Codex, Claude and VS Code: a list of sections on the left, one calm column of
// settings on the right, and a search box that finds any setting by name. Every row is a label, one line saying
// what it does, and the control. Every choice starts on a sensible default.

type Pane = 'general' | 'models' | 'agent' | 'appearance' | 'keyboard' | 'mcp' | 'memory' | 'about'
const PANES: { id: Pane; label: string; icon: IconName; sub: string }[] = [
  { id: 'general', label: 'General', icon: 'gear', sub: 'You, notifications, voice and updates.' },
  { id: 'models', label: 'Models', icon: 'sparkle', sub: 'Where Croo sends your messages: a Claude or ChatGPT subscription, an API key, or a model on this Mac.' },
  { id: 'agent', label: 'Agent', icon: 'brain', sub: 'How Croo works: what it may do without asking, how hard it thinks, and what you always want it to know.' },
  { id: 'appearance', label: 'Appearance', icon: 'pencil', sub: 'Theme, colours, text and layout.' },
  { id: 'keyboard', label: 'Keyboard', icon: 'code', sub: 'Sending messages and shortcuts.' },
  { id: 'mcp', label: 'Tools (MCP)', icon: 'plug', sub: 'Give the agent tools from other apps and services, in Code mode.' },
  { id: 'memory', label: 'Memory', icon: 'list', sub: 'What Croo remembers about you between chats.' },
  { id: 'about', label: 'About', icon: 'file', sub: 'Version, privacy and credits.' },
]

let page: HTMLElement | null = null
let pane: Pane = (PANES.find((p) => p.id === remember.get('settingsPane'))?.id as Pane) ?? 'general'
let query = ''
/** Which inline panel is open on each provider card. */
const panels = new Map<string, 'key' | 'models' | 'price'>()
let redraw: (() => void) | undefined
/** A state change arrived while the user was typing in a field: repaint once they leave it. */
let deferred = false

export function closeSettings() {
  page?.remove()
  page = null
  redraw = undefined
  document.removeEventListener('keydown', onKey, true)
  document.getElementById('app')?.classList.remove('in-settings')
}

const onKey = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || document.querySelector('.modal')) return
  e.stopPropagation()
  const search = page?.querySelector<HTMLInputElement>('.sp-search input')
  if (search && search.value) {
    search.value = ''
    search.dispatchEvent(new Event('input'))
  } else closeSettings()
}

// ---- building blocks ----

/** One setting: what it is, a line on what it does, and its control. */
const row = (title: string, sub: string | null, control: HTMLElement | null, extra = '') =>
  h('div', { class: `sp-row ${extra}` }, h('div', { class: 'sp-row-text' }, h('b', null, title), sub ? h('small', null, sub) : null), control ? h('div', { class: 'sp-row-ctl' }, control) : null)

/** A titled card of rows (or anything else). */
const group = (label: string | null, ...children: (HTMLElement | HTMLElement[] | null)[]) =>
  h('section', { class: 'sp-group' }, label ? h('h3', { class: 'sp-group-label' }, label) : null, h('div', { class: 'sp-card' }, ...children.flat().filter(Boolean) as HTMLElement[]))

/** A group whose content is not rows: cards, pickers, lists. */
const block = (label: string | null, ...children: (HTMLElement | HTMLElement[] | null)[]) =>
  h('section', { class: 'sp-group' }, label ? h('h3', { class: 'sp-group-label' }, label) : null, ...children.flat().filter(Boolean) as HTMLElement[])

const seg = (options: { id: string; label: string }[], current: string, pick: (id: string) => void, label: string) => {
  const el = h('div', { class: 'seg-ctl', role: 'radiogroup', 'aria-label': label })
  const paint = (cur: string) =>
    el.replaceChildren(...options.map((o) => h('button', { class: cur === o.id ? 'on' : '', type: 'button', role: 'radio', 'aria-checked': cur === o.id, onClick: () => (pick(o.id), paint(o.id)) }, o.label)))
  paint(current)
  return el
}

const toggle = (on: boolean, set: (on: boolean) => void, label: string) => {
  const sw = h('input', { class: 'switch', type: 'checkbox', role: 'switch', 'aria-label': label, onChange: (e: Event) => set((e.target as HTMLInputElement).checked) })
  sw.checked = on
  return sw
}

const prefSeg = (key: PrefKey) => seg(PREFS[key].options, getPref(key), (id) => setPref(key, id), PREFS[key].label)

// ---- the page ----

export function openSettings(to?: Pane | Event) {
  if (typeof to === 'string') pane = to
  if (page) return typeof to === 'string' ? paint() : closeSettings()
  query = ''
  const nav = h('nav', { class: 'sp-nav-list', 'aria-label': 'Settings sections' })
  const main = h('main', { class: 'sp-main' })
  const search = h('input', { type: 'search', placeholder: 'Search settings', spellcheck: 'false', 'aria-label': 'Search settings' }) as HTMLInputElement
  search.addEventListener('input', () => {
    query = search.value.trim().toLowerCase()
    paint()
  })
  page = h(
    'div',
    { class: 'settings-page', role: 'dialog', 'aria-label': 'Settings' },
    h(
      'aside',
      { class: 'sp-nav' },
      h('div', { class: 'sp-nav-top drag' }),
      h('button', { class: 'sp-back', type: 'button', onClick: closeSettings, title: 'Back to Croo (Esc)' }, icon('back', 15), h('span', null, 'Back to app'), h('kbd', null, 'esc')),
      h('label', { class: 'sp-search' }, icon('search', 14), search),
      nav,
      h('span', { class: 'push-down' }),
      h('div', { class: 'sp-ver' }, `Croo ${store.state.version}`),
    ),
    h('div', { class: 'sp-body' }, h('div', { class: 'sp-body-top drag' }), main),
  )
  document.getElementById('modal-root')!.append(page)
  document.getElementById('app')?.classList.add('in-settings')
  document.addEventListener('keydown', onKey, true)
  page.addEventListener('focusout', () => setTimeout(() => deferred && !typing() && ((deferred = false), paint())))

  function paint() {
    if (!page) return
    redraw = paint
    nav.replaceChildren(
      ...PANES.map((p) =>
        h(
          'button',
          {
            class: `nav-btn ${!query && pane === p.id ? 'on' : ''}`,
            type: 'button',
            'aria-current': !query && pane === p.id ? 'page' : undefined,
            onClick: () => {
              pane = p.id
              remember.set('settingsPane', p.id)
              search.value = query = ''
              main.scrollTop = 0
              paint()
            },
          },
          icon(p.icon, 15),
          p.label,
        ),
      ),
    )
    const top = main.scrollTop
    const content = h('div', { class: 'sp-content' })
    if (!query) {
      const info = PANES.find((p) => p.id === pane)!
      content.append(h('header', { class: 'sp-head' }, h('h1', null, info.label), h('p', null, info.sub)), ...render(pane))
    } else {
      // Search: every section, filtered down to the rows and groups that mention the words.
      let found = 0
      for (const p of PANES) {
        const groups = render(p.id).filter((g) => {
          const label = g.querySelector('.sp-group-label')?.textContent?.toLowerCase() ?? ''
          const rows = [...g.querySelectorAll<HTMLElement>('.sp-row')]
          if (label.includes(query) || p.label.toLowerCase().includes(query)) return true
          if (rows.length) {
            let any = false
            for (const r of rows) (r.textContent!.toLowerCase().includes(query) ? (any = true) : r.remove())
            return any
          }
          return g.textContent!.toLowerCase().includes(query)
        })
        if (!groups.length) continue
        found += groups.length
        content.append(h('h2', { class: 'sp-found' }, p.label), ...groups)
      }
      if (!found) content.append(h('div', { class: 'sp-empty' }, h('b', null, `No settings match “${search.value.trim()}”`), h('small', null, 'Try a shorter word, like “theme”, “key” or “model”.')))
    }
    main.replaceChildren(content)
    main.scrollTop = top
  }
  paint()
}

const typing = () => {
  const a = document.activeElement
  return !!page && !!a && page.contains(a) && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'search', 'button'].includes((a as HTMLInputElement).type)))
}

/** The provider list and the rest follow state changes while the page is open, but never under the user's typing. */
export function refreshSettings() {
  if (!page) return
  if (typing()) deferred = true
  else redraw?.()
}

function render(p: Pane): HTMLElement[] {
  switch (p) {
    case 'general':
      return generalPane()
    case 'models':
      return modelsPane()
    case 'agent':
      return agentPane()
    case 'appearance':
      return appearancePane()
    case 'keyboard':
      return keyboardPane()
    case 'mcp':
      return mcpPane()
    case 'memory':
      return memoryPane()
    case 'about':
      return aboutPane()
  }
}

// ---- General ----

/** Square, downscaled copy of the chosen picture so the config stays small. */
const toAvatar = (file: File) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader()
    reader.onerror = () => resolve('')
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const size = Math.min(img.width, img.height)
        const c = document.createElement('canvas')
        c.width = c.height = 160
        c.getContext('2d')!.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 160, 160)
        resolve(c.toDataURL('image/jpeg', 0.85))
      }
      img.onerror = () => resolve('')
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })

function profileRow() {
  const s = store.state
  const name = h('input', { class: 'input', type: 'text', placeholder: 'Your name', maxlength: 40, value: s.userName, 'aria-label': 'Your name' }) as HTMLInputElement
  name.addEventListener('change', () => void croo.setUser(name.value, store.state.avatar))
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true }) as HTMLInputElement
  file.addEventListener('change', async () => {
    const f = file.files?.[0]
    const pic = f ? await toAvatar(f) : ''
    if (pic) await croo.setUser(name.value, pic)
  })
  return h(
    'div',
    { class: 'sp-row sp-profile' },
    s.avatar ? h('img', { class: 'avatar big', src: s.avatar, alt: '' }) : h('span', { class: 'avatar big blank' }, (s.userName || 'U').slice(0, 1).toUpperCase()),
    h('div', { class: 'profile-fields' }, h('small', null, 'Croo uses your name now and then. It stays on this Mac.'), name, h('div', { class: 'profile-btns' }, h('button', { class: 'btn small', type: 'button', onClick: () => file.click() }, s.avatar ? 'Change picture' : 'Choose picture'), s.avatar ? h('button', { class: 'btn small ghost', type: 'button', onClick: () => void croo.setUser(name.value, '') }, 'Remove') : null, file)),
  )
}

function voiceControl() {
  const v = store.state.voice
  return !v.engine
    ? h('span', { class: 'muted' }, 'Not in this build')
    : v.status === 'ready'
      ? h('span', { class: 'pill' }, 'Ready')
      : v.status === 'downloading'
        ? h('span', { class: 'muted' }, `Downloading… ${Math.round(v.progress * 100)}%`)
        : h('button', { class: 'btn small primary', type: 'button', onClick: () => void croo.downloadVoice() }, `Download · ${Math.round(v.bytes / 1e6)} MB`)
}

function updateRow() {
  const u = store.state.update
  const status = h('small', null, u ? `Version ${u.version} is available.` : `You have Croo ${store.state.version}, the latest version.`)
  const btn = h('button', { class: `btn small ${u ? 'primary' : ''}`, type: 'button' }, u ? (u.zip ? 'Update and restart' : 'Download') : 'Check now') as HTMLButtonElement
  btn.addEventListener('click', async () => {
    if (u) {
      btn.disabled = true
      if (!u.zip) status.textContent = 'Opening download…'
      const err = await installUpdate()
      btn.disabled = false
      status.textContent = err ?? `Version ${u.version} is available.`
      return
    }
    btn.disabled = true
    status.textContent = 'Checking…'
    const r = await croo.checkUpdate()
    btn.disabled = false
    status.textContent = !r.ok ? r.error : r.update ? `Version ${r.update.version} is available.` : `You have Croo ${store.state.version}, the latest version.`
    if (r.ok && r.update) refreshSettings()
  })
  const fill = h('div', { class: 'update-fill' })
  const el = h('div', { class: 'sp-row update-row' }, h('div', { class: 'sp-row-text' }, h('b', null, 'Croo version'), status), h('div', { class: 'sp-row-ctl' }, btn), fill)
  const show = () => {
    const p = updateProgress
    if (!u || !p) return
    btn.disabled = true
    status.textContent = p.text
    fill.style.width = p.fraction !== undefined ? `${p.fraction * 100}%` : '0'
    fill.classList.toggle('indeterminate', p.fraction === undefined)
  }
  show()
  const stop = onUpdateProgress(() => (el.isConnected ? show() : stop()))
  return el
}

function generalPane() {
  const s = store.state
  return [
    group('You', profileRow()),
    group(
      'While you work',
      row('Notifications', 'Tell me when a task finishes or needs my OK while Croo is in the background.', toggle(s.notify, (on) => void croo.setNotify(on), 'Notifications')),
      row('Dictation', 'Talk instead of typing with the mic button. Speech becomes text on this Mac with Whisper; nothing is uploaded.', voiceControl()),
      s.voice.error ? h('p', { class: 'form-error sp-pad' }, s.voice.error) : null,
    ),
    group('Updates', updateRow()),
  ]
}

// ---- Models ----

function profileCard(p: AppState['profiles'][number], demo: boolean) {
  const open = panels.get(p.name)
  const flip = (kind: 'key' | 'models' | 'price') => {
    panels.get(p.name) === kind ? panels.delete(p.name) : panels.set(p.name, kind)
    refreshSettings()
  }
  const close = () => (panels.delete(p.name), refreshSettings())
  const active = p.active && !demo
  return h(
    'div',
    { class: `pcard ${active ? 'active' : ''} ${p.hasKey ? '' : 'nokey'}` },
    h(
      'div',
      { class: 'pcard-top' },
      h('div', { class: 'pcard-id' }, h('span', { class: 'pcard-name' }, p.subscription ? SUBSCRIPTIONS[p.subscription].label : p.name), h('span', { class: 'pcard-host' }, p.subscription ? `${prettyModel(p.model)} · ${SUBSCRIPTIONS[p.subscription].plan} plan` : `${prettyModel(p.model)} · ${p.provider}`)),
      h('span', { class: 'push-right' }),
      active ? h('span', { class: 'pill' }, 'In use') : h('button', { class: 'btn small primary', type: 'button', onClick: () => void croo.useProfile(p.name) }, 'Use'),
      h('button', { class: 'icon-btn small danger', type: 'button', title: 'Remove', 'aria-label': `Remove ${p.name}`, onClick: () => (panels.delete(p.name), void croo.removeProfile(p.name)) }, icon('trash', 14)),
    ),
    h('div', { class: 'pcard-row' }, h('span', { class: 'pcard-label' }, 'Model'), h('span', { class: 'mono pcard-val' }, p.model), h('button', { class: `btn small ${open === 'models' ? 'on' : ''}`, type: 'button', disabled: !p.hasKey, onClick: () => flip('models') }, 'Change')),
    ...(p.subscription
      ? [
          h('div', { class: 'pcard-row' }, h('span', { class: 'pcard-label' }, 'Sign-in'), h('span', { class: 'pcard-val' }, `Your ${SUBSCRIPTIONS[p.subscription].binary} login`, h('em', null, ` · change it with ${SUBSCRIPTIONS[p.subscription].login}`))),
          h('div', { class: 'pcard-row' }, h('span', { class: 'pcard-label' }, 'Cost'), h('span', { class: 'pcard-val' }, 'Included in your plan', h('em', null, ' · counts against its usage limits'))),
        ]
      : [
          h(
            'div',
            { class: 'pcard-row' },
            h('span', { class: 'pcard-label' }, 'API key'),
            p.hasKey
              ? h('span', { class: 'pcard-val' }, p.local && !p.keyHint ? 'Not needed for a local server' : p.keyHint, p.keySource === 'saved' ? h('em', null, store.state.secureKeys ? ' · encrypted in your keychain' : ' · saved on this Mac') : p.keySource === 'env' ? h('em', null, ' · from an environment variable') : null)
              : h('span', { class: 'pcard-val warn' }, 'No key yet'),
            h('button', { class: `btn small ${open === 'key' ? 'on' : ''} ${p.hasKey ? '' : 'primary'}`, type: 'button', onClick: () => flip('key') }, p.hasKey ? 'Update' : 'Add key'),
          ),
          h(
            'div',
            { class: 'pcard-row' },
            h('span', { class: 'pcard-label' }, 'Price'),
            h('span', { class: 'pcard-val' }, p.price ? (p.price.source === 'local' ? 'Free (local server)' : `$${p.price.input} in · $${p.price.output} out per 1M tokens`) : 'Unknown', p.price && p.price.source !== 'local' ? h('em', null, p.price.source === 'custom' ? ' · yours' : ' · list price') : null),
            h('button', { class: `btn small ${open === 'price' ? 'on' : ''}`, type: 'button', onClick: () => flip('price') }, p.price?.source === 'custom' ? 'Edit' : 'Set'),
          ),
        ]),
    open === 'key' && !p.subscription ? keyForm(p.name, close) : null,
    open === 'price' && !p.subscription ? priceForm(p, close) : null,
    open === 'models' ? h('div', { class: 'pcard-models' }, modelList({ profile: p.name, current: p.model, autofocus: true, onPick: (id) => void croo.setModel(p.name, id) })) : null,
  )
}

/** A subscription that is not connected yet: say what it needs and offer to connect it. */
function subscriptionOffer(preset: Preset) {
  const info = SUBSCRIPTIONS[preset.type as 'claude-code' | 'codex']
  const status = h('small', { class: 'sub-status' }, h('span', { class: 'spinner' }), 'Checking…')
  const btn = h('button', { class: 'btn small', type: 'button', onClick: () => connect(preset) }, 'Connect') as HTMLButtonElement
  void croo.subscriptionStatus().then((all) => {
    const st = all.find((x) => x.id === preset.type)
    const ok = !!st?.signedIn
    status.className = `sub-status ${ok ? 'ok' : 'bad'}`
    status.replaceChildren(icon(ok ? 'check' : 'x', 12), h('span', null, ok ? `Ready: ${info.binary}${st?.version ? ` ${st.version}` : ''} is signed in${st?.account ? ` (${st.account})` : ''}.` : !st?.installed ? `Needs the ${info.binary} command.` : 'Not signed in yet.'))
    if (ok) btn.classList.add('primary')
  })
  return h(
    'div',
    { class: 'pcard offer' },
    h('div', { class: 'pcard-top' }, h('div', { class: 'pcard-id' }, h('span', { class: 'pcard-name' }, info.label), h('span', { class: 'pcard-host' }, `Use your ${info.plan} plan. No API key; Croo never sees your login.`)), h('span', { class: 'push-right' }), btn),
    status,
  )
}

/** Open the setup for one provider in place of the page content. */
function connect(preset?: Preset) {
  const main = page?.querySelector('.sp-main')
  if (!main) return
  redraw = undefined
  const back = () => openSettings('models')
  main.replaceChildren(h('div', { class: 'sp-content' }, h('header', { class: 'sp-head' }, h('h1', null, preset ? `Connect ${preset.label}` : 'Add a provider'), h('p', null, 'Croo checks the connection before saving it.')), h('div', { class: 'sp-card sp-pad' }, providerSetup(back, back, preset))))
}

function modelsPane(): HTMLElement[] {
  const { demo } = store.state
  const profiles = store.state.profiles.filter((p) => !p.engine)
  const subs = profiles.filter((p) => p.subscription)
  const keys = profiles.filter((p) => !p.subscription)
  const using = profiles.find((p) => p.active)
  const missing = PRESETS.filter((p) => p.subscription && !subs.some((s) => s.subscription === p.type))
  return [
    using && !demo
      ? h('div', { class: 'sp-using' }, h('span', { class: 'sp-using-dot' }), h('span', null, 'Croo is using ', h('b', null, prettyModel(using.model)), ` through ${using.subscription ? SUBSCRIPTIONS[using.subscription].label : using.name}.`), h('small', null, 'Switch models any time from the picker under the message box.'))
      : demo
        ? h('div', { class: 'sp-using' }, h('span', { class: 'sp-using-dot demo' }), h('span', null, 'Croo is in ', h('b', null, 'demo mode'), '. Connect a model below to start for real.'))
        : h('span', { hidden: true }),
    block('Subscriptions', h('p', { class: 'sp-note' }, 'Already pay for Claude or ChatGPT? Croo can run on that plan through the official command-line tool, with nothing to paste.'), h('div', { class: 'profiles' }, subs.map((p) => profileCard(p, demo)), missing.map(subscriptionOffer))),
    block(
      'API keys and servers',
      keys.length ? h('div', { class: 'profiles' }, keys.map((p) => profileCard(p, demo))) : h('p', { class: 'sp-note' }, 'Pay per use with a key from Anthropic, OpenAI, Google, OpenRouter, Groq and others, or point Croo at a local server like Ollama or LM Studio.'),
      h('div', { class: 'sp-actions' }, h('button', { class: 'btn', type: 'button', onClick: () => connect() }, icon('plus', 14), 'Add a provider')),
    ),
    block('On this Mac', h('p', { class: 'sp-note' }, 'Free, private and offline. Slower than the big models, but good for quick questions.'), localCards()),
  ]
}

function keyForm(name: string, close: () => void): HTMLElement {
  const input = h('input', { class: 'input', type: 'password', placeholder: 'Paste the new API key', spellcheck: 'false', autocomplete: 'off' }) as HTMLInputElement
  const error = h('p', { class: 'form-error', role: 'alert' })
  const save = h('button', { class: 'btn primary', type: 'submit' }, 'Verify & save') as HTMLButtonElement
  requestAnimationFrame(() => input.focus())
  return h(
    'form',
    {
      class: 'inline-form',
      onSubmit: async (e: Event) => {
        e.preventDefault()
        error.textContent = ''
        save.disabled = true
        save.textContent = 'Checking…'
        const res = await croo.updateKey(name, input.value)
        if (res.ok) return close()
        error.textContent = res.error
        save.disabled = false
        save.textContent = 'Verify & save'
      },
    },
    h('div', { class: 'inline-row' }, input, save, h('button', { class: 'btn ghost', type: 'button', onClick: close }, 'Cancel')),
    error,
  )
}

function priceForm(p: AppState['profiles'][number], close: () => void): HTMLElement {
  const num = (v?: number) => h('input', { class: 'input small', type: 'number', min: '0', step: '0.01', placeholder: '0.00', value: v === undefined ? '' : String(v), 'aria-label': 'Dollars per million tokens' }) as HTMLInputElement
  const input = num(p.price?.source === 'custom' ? p.price.input : undefined)
  const output = num(p.price?.source === 'custom' ? p.price.output : undefined)
  const save = () => {
    const i = parseFloat(input.value)
    const o = parseFloat(output.value)
    void croo.setPrice(p.name, Number.isFinite(i) ? i : undefined, Number.isFinite(o) ? o : undefined).then(close)
  }
  return h(
    'div',
    { class: 'inline-form' },
    h('div', { class: 'inline-row price-row' }, h('label', null, h('span', null, 'Input $ / 1M'), input), h('label', null, h('span', null, 'Output $ / 1M'), output)),
    h('p', { class: 'muted' }, 'Used for the cost estimate under each reply. Claude list prices are built in; set your own for other providers. Leave both empty to reset.'),
    h('div', { class: 'inline-row' }, h('button', { class: 'btn primary', type: 'button', onClick: save }, 'Save'), h('button', { class: 'btn ghost', type: 'button', onClick: close }, 'Cancel')),
  )
}

// ---- Agent ----

const MODE_OPTIONS: { id: PermissionMode; label: string; icon: IconName; desc: string; tag?: string }[] = [
  { id: 'manual', label: 'Manual', icon: 'shield', desc: 'Asks before every action, even reading a file.' },
  { id: 'auto', label: 'Auto', icon: 'shieldCheck', desc: 'Reads, edits in the folder and safe commands run. Anything else asks.', tag: 'Recommended' },
  { id: 'plan', label: 'Plan', icon: 'map', desc: 'Researches without changing anything, then asks you to approve a plan.' },
  { id: 'bypass', label: 'Bypass', icon: 'bolt', desc: 'Never asks. Commands run immediately.' },
]
const EFFORT_OPTIONS: { id: Effort; label: string }[] = [
  { id: 'auto', label: 'Adaptive' }, { id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }, { id: 'xhigh', label: 'Extra high' }, { id: 'max', label: 'Max' },
]
const INSTRUCTION_IDEAS = ['Reply in British English.', 'Explain your changes briefly before you make them.', 'Prefer small, focused commits with clear messages.', 'I use pnpm, not npm.']

function instructionsBox() {
  const saved = store.state.instructions ?? ''
  const box = h('textarea', { class: 'input sp-instructions', rows: 5, maxlength: 8000, placeholder: 'For example: Reply in British English. I use pnpm, not npm. Keep explanations short.', 'aria-label': 'Custom instructions' }) as HTMLTextAreaElement
  box.value = saved
  const state = h('small', { class: 'sp-saved' })
  const save = () => {
    if (box.value.trim() === (store.state.instructions ?? '')) return
    void croo.setInstructions(box.value).then(() => {
      state.textContent = 'Saved'
      setTimeout(() => (state.textContent = ''), 1600)
    })
  }
  box.addEventListener('change', save)
  const ideas = h(
    'div',
    { class: 'sp-ideas' },
    INSTRUCTION_IDEAS.map((t) =>
      h('button', { class: 'chipbtn', type: 'button', onClick: () => ((box.value = `${box.value.trim()}${box.value.trim() ? '\n' : ''}${t}`), save(), box.focus()) }, icon('plus', 11), t),
    ),
  )
  return h('div', { class: 'sp-row sp-col' }, h('div', { class: 'sp-row-text' }, h('b', null, 'Custom instructions'), h('small', null, 'Added to every conversation, with every model and subscription. Rules for one project belong in its AGENTS.md.')), box, h('div', { class: 'sp-instr-foot' }, ideas, state))
}

function agentPane() {
  const s = store.state
  const active = s.profiles.find((p) => p.active)
  return [
    block(
      'Permissions',
      h('p', { class: 'sp-note' }, 'What Croo may do without asking. You can change it for one chat from the message box, or with ⇧Tab.'),
      h(
        'div',
        { class: 'opts', role: 'radiogroup', 'aria-label': 'Permission mode' },
        MODE_OPTIONS.map((o) =>
          h('button', { class: `opt mode-${o.id} ${s.permissionMode === o.id ? 'on' : ''}`, type: 'button', role: 'radio', 'aria-checked': s.permissionMode === o.id, onClick: () => void croo.setMode(o.id) }, icon(o.icon, 18), h('b', null, o.label, o.tag ? h('em', { class: 'sp-tag' }, o.tag) : null), h('small', null, o.desc)),
        ),
      ),
    ),
    group('Instructions', instructionsBox()),
    group(
      'Thinking',
      row(
        'Reasoning effort',
        active?.efforts.length ? `${prettyModel(active.model)} takes ${active.efforts.join(', ')}. Higher thinks longer and costs more; Adaptive lets the model decide.` : 'The current model has no effort setting. This applies to models that do.',
        seg(EFFORT_OPTIONS, s.effort, (id) => void croo.setEffort(id as Effort), 'Reasoning effort'),
        'sp-wrap',
      ),
      row('Show thinking', 'Whether the model’s reasoning starts open or folded in the conversation.', prefSeg('thinking')),
    ),
    group(
      'Checks',
      row('Check files after edits', 'Runs the TypeScript compiler, or a syntax check for JavaScript, Python, JSON and Go, and tells Croo about errors straight away.', toggle(s.diagnostics, (on) => void croo.setDiagnostics(on), 'Check files after edits')),
      row('Project instructions', 'Croo reads AGENTS.md, CLAUDE.md and CROO.md in each folder at the start of every turn. Type /init in a chat to have Croo write one.', null),
    ),
  ]
}

// ---- Appearance ----

function themeCards() {
  const el = h('div', { class: 'sp-themes', role: 'radiogroup', 'aria-label': 'Theme' })
  const paint = () => {
    const cur = currentTheme()
    el.replaceChildren(
      ...MODES.map((m) =>
        h(
          'button',
          { class: `sp-theme ${m.id} ${cur === m.id ? 'on' : ''}`, type: 'button', role: 'radio', 'aria-checked': cur === m.id, onClick: () => (applyMode(m.id), paint()) },
          h('span', { class: 'sp-theme-art', 'aria-hidden': 'true' }, h('i', { class: 'a' }), h('i', { class: 'b' }), h('i', { class: 'c' })),
          h('span', null, m.label),
        ),
      ),
    )
  }
  paint()
  return el
}

function accentPicker() {
  const el = h('div', { class: 'sp-accents', role: 'radiogroup', 'aria-label': 'Accent colour' })
  const paint = () => {
    const cur = getPref('accent')
    el.replaceChildren(
      ...PREFS.accent.options.map((o) =>
        h('button', { class: `sp-accent ${cur === o.id ? 'on' : ''}`, type: 'button', role: 'radio', title: o.label, 'aria-label': o.label, 'aria-checked': cur === o.id, style: `--sw:${o.color}`, onClick: () => (setPref('accent', o.id), paint()) }, cur === o.id ? icon('check', 12) : null),
      ),
    )
  }
  paint()
  return el
}

function palettePicker() {
  const el = h('div', { class: 'palettes', role: 'radiogroup', 'aria-label': 'Colour palette' })
  const paint = () => {
    const cur = remember.get('palette') ?? 'default'
    el.replaceChildren(
      ...PALETTES.map((p) =>
        h('button', { class: `palette ${cur === p.id ? 'on' : ''}`, type: 'button', role: 'radio', 'aria-checked': cur === p.id, onClick: () => (applyPalette(p.id), paint()) }, h('span', { class: 'swatches' }, p.swatch.map((c) => h('i', { style: `background:${c}` }))), h('b', null, p.label), h('small', null, p.note)),
      ),
    )
  }
  paint()
  return el
}

function fontSelect() {
  const sel = h('select', { class: 'input select', 'aria-label': 'Font', onChange: () => applyFont(sel.value) }, FONTS.map((f) => h('option', { value: f.id }, f.label))) as HTMLSelectElement
  sel.value = remember.get('font') ?? 'default'
  return sel
}

/** Three icons, the same frog in different colours; the one picked becomes the Dock icon. */
const iconPicker = () =>
  h(
    'div',
    { class: 'app-icons', role: 'radiogroup', 'aria-label': 'App icon' },
    APP_ICONS.map((i) =>
      h('button', { class: `app-icon ${store.state.appIcon === i.id ? 'on' : ''}`, type: 'button', role: 'radio', 'aria-checked': store.state.appIcon === i.id, onClick: () => void croo.setAppIcon(i.id) }, h('img', { src: `icons/${i.file}`, alt: '', width: 64, height: 64, draggable: 'false' }), h('small', null, i.label)),
    ),
  )

function appearancePane() {
  return [
    block('Theme', themeCards()),
    group(
      'Colour',
      row('Accent colour', 'Buttons, links, the busy light and your selection.', accentPicker()),
      h('div', { class: 'sp-row sp-col' }, h('div', { class: 'sp-row-text' }, h('b', null, 'Palette'), h('small', null, 'The base colours behind everything.')), palettePicker()),
    ),
    group(
      'Text and layout',
      row('Font', 'The typeface for Croo’s text. Code stays monospaced.', fontSelect()),
      row('Text size', 'Scales the whole window.', prefSeg('textSize'), 'sp-wrap'),
      row('Density', 'How much room messages and lists get.', prefSeg('density'), 'sp-wrap'),
      row('Conversation width', 'How wide the column of messages may grow.', prefSeg('width'), 'sp-wrap'),
    ),
    block('App icon', h('p', { class: 'sp-note' }, 'The icon in your Dock while Croo is open.'), iconPicker()),
    h(
      'div',
      { class: 'sp-actions end' },
      h('button', { class: 'btn ghost', type: 'button', onClick: () => (resetAppearance(), refreshSettings()) }, icon('undo', 14), 'Reset appearance to defaults'),
    ),
  ]
}

// ---- Keyboard ----

const SHORTCUTS: [string, string][] = [
  ['⌘N', 'New session'], ['⌘K', 'Search chats and files'], ['⌘1 / ⌘2', 'Chat / Code mode'], ['⌘O', 'Add folder'], ['⌘B', 'Show or hide the sidebar'],
  ['⌘J', 'Terminal'], ['⌘⇧E', 'Files'], ['⌘⇧G', 'Changes'], ['⌘⇧B', 'Browser'], ['⇧Tab', 'Cycle permission mode'],
  ['⌘↵', 'Allow an approval'], ['Esc', 'Stop Croo, or deny an approval'], ['⌘,', 'Settings'],
]
const keys = (k: string) => h('span', { class: 'sc-keys' }, (k.match(/Esc|⌘|⇧|⌥|⌃|↵|Tab|\/|[A-Za-z0-9,]+/g) ?? []).map((t) => (t === '/' ? h('i', null, '/') : h('kbd', null, t))))

function keyboardPane() {
  return [
    group('Message box', row('Send with', 'With ⌘↵, Return adds a new line instead, which suits long messages.', prefSeg('sendKey'))),
    group('Shortcuts', ...SHORTCUTS.map(([k, d]) => row(d, null, keys(k), 'sp-tight'))),
  ]
}

// ---- Tools (MCP) ----

function mcpCard(s: McpServerInfo) {
  const state = s.disabled ? 'Off' : s.status === 'ready' ? `${s.tools.length} tool${s.tools.length === 1 ? '' : 's'}` : s.status === 'connecting' ? 'Connecting…' : s.status === 'error' ? 'Failed' : 'Off'
  return h(
    'div',
    { class: `pcard mcp-card ${s.status}` },
    h(
      'div',
      { class: 'pcard-top' },
      h('div', { class: 'pcard-id' }, h('span', { class: 'pcard-name' }, s.name), h('span', { class: `pill mcp-${s.disabled ? 'off' : s.status}` }, state)),
      h('span', { class: 'push-right' }),
      s.status === 'error' || s.status === 'ready' ? h('button', { class: 'icon-btn small', type: 'button', title: 'Reconnect', 'aria-label': 'Reconnect', onClick: () => void croo.mcpRestart(s.name) }, icon('refresh', 14)) : null,
      toggle(!s.disabled, (on) => void croo.mcpToggle(s.name, on), `Turn ${s.name} on or off`),
      h('button', { class: 'icon-btn small danger', type: 'button', title: 'Remove server', 'aria-label': 'Remove server', onClick: () => void croo.mcpRemove(s.name) }, icon('trash', 14)),
    ),
    h('div', { class: 'pcard-row' }, h('span', { class: 'pcard-label' }, s.transport === 'http' ? 'URL' : 'Command'), h('span', { class: 'mono pcard-val', title: s.target }, s.target)),
    s.error ? h('p', { class: 'form-error' }, s.error) : null,
    s.tools.length ? h('p', { class: 'muted mcp-tools' }, s.tools.join(' · ')) : null,
  )
}

function mcpPane() {
  const servers = store.state.mcpServers
  const text = h('textarea', {
    class: 'input mono mcp-input',
    rows: 4,
    spellcheck: 'false',
    'aria-label': 'Server command, URL or JSON',
    placeholder: 'npx -y @modelcontextprotocol/server-filesystem ~/Documents\nhttps://mcp.example.com/mcp\n{"mcpServers": {"github": {"command": "npx", "args": ["-y", "@modelcontextprotocol/server-github"]}}}',
  }) as HTMLTextAreaElement
  const name = h('input', { class: 'input', placeholder: 'Name (optional)', spellcheck: 'false', 'aria-label': 'Server name' }) as HTMLInputElement
  const err = h('p', { class: 'form-error' })
  const add = async () => {
    err.textContent = ''
    const r = await croo.mcpAdd(text.value, name.value)
    if (!r.ok) err.textContent = r.error
    else (text.value = ''), (name.value = '')
  }
  return [
    block('Servers', servers.length ? h('div', { class: 'profiles' }, servers.map(mcpCard)) : h('p', { class: 'sp-note' }, 'No servers yet. Add one below.')),
    block(
      'Add a server',
      h('p', { class: 'sp-note' }, 'Paste a command, a URL, or the JSON from a server’s README. The usual "mcpServers" format works, so you can copy it from Claude, Cursor or VS Code settings.'),
      h('div', { class: 'sp-card sp-pad' }, text, h('div', { class: 'mcp-add' }, name, h('button', { class: 'btn primary', type: 'button', onClick: () => void add() }, 'Add server')), err),
      h('p', { class: 'sp-note' }, 'Servers run on this Mac with your permissions, so add only ones you trust. Tokens in "env" and "headers" are ', store.state.secureKeys ? 'encrypted with your keychain.' : 'saved in ~/.config/croo.', ' In Auto mode Croo asks before each MCP tool call unless the server marks the tool read-only.'),
    ),
  ]
}

// ---- Memory ----

function memoryPane() {
  const st = store.state
  return [
    group('Memory', row('Let Croo remember things about me', 'In Chat mode it saves what seems important and uses it in later chats. Stored in memory.md on this Mac.', toggle(st.memory, (on) => void croo.setMemory(on), 'Memory'))),
    block(
      'What Croo remembers',
      st.memoryEntries.length
        ? h(
            'div',
            { class: 'sp-card' },
            st.memoryEntries.map((e, i) => h('div', { class: 'sp-row sp-tight' }, h('div', { class: 'sp-row-text' }, h('span', null, e.text), h('small', null, e.date)), h('button', { class: 'icon-btn small', type: 'button', title: 'Forget this', 'aria-label': 'Forget this', onClick: () => void croo.removeMemory(i) }, icon('x', 13)))),
          )
        : h('p', { class: 'sp-note' }, st.memory ? 'Nothing remembered yet.' : 'Memory is off. Croo won’t save or use notes.'),
      st.memoryEntries.length ? h('div', { class: 'sp-actions' }, h('button', { class: 'btn small ghost danger', type: 'button', onClick: () => void croo.clearMemory() }, 'Forget everything')) : null,
    ),
  ]
}

// ---- About ----

function aboutPane() {
  const s = store.state
  return [
    h('div', { class: 'sp-about' }, new Frog(84, 'idle', { intro: 'wave' }).el, h('div', null, h('b', null, 'Croo'), h('small', null, `Version ${s.version}`))),
    group('Updates', updateRow()),
    group(
      'Privacy',
      row('Keys', s.secureKeys ? 'API keys are encrypted with your Mac’s keychain before they are written to disk.' : 'API keys are saved in ~/.config/croo, readable only by you.', null),
      row('Chats', 'Chats and folders stay in ~/.local/share/croo. The only network calls are to the model provider you choose. No account, no telemetry.', null),
    ),
    h('div', { class: 'built-by' }, 'Built by ', h('button', { class: 'crooli-link', type: 'button', title: 'crooli.com', onClick: () => void croo.openExternal('https://crooli.com') }, 'Crooli')),
  ]
}
