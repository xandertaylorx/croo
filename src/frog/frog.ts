/**
 * The frog on a page: a canvas that follows the Brain. The element takes up only the frog's own footprint; the
 * canvas spills out around it for hops and props, so nothing on the page has to move when the frog does.
 * One timer serves every frog, and it sleeps until the next pose is due.
 */
import { Brain, type FrogState } from './brain.js'
import type { ClipName } from './clips.js'
import { BOX, CX, GROUND, H, W, draw, type Cell, type Drawn, type Ink, type Pose } from './rig.js'

type Palette = Record<Ink, string>

const PROPS = { k: '#10231a', w: '#f7f7f2', r: '#e8645a', y: '#f4c84a', u: '#5b9cf0', p: '#ff8fa3', g: '#aeb6b2', G: '#6d7672', n: '#b07a4a' }

let probe: CanvasRenderingContext2D | null = null
/** Any CSS colour as [r, g, b]. */
function rgb(css: string): [number, number, number] {
  probe ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!
  probe.clearRect(0, 0, 1, 1)
  probe.fillStyle = css
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
  return [r, g, b]
}
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(' ')})`

/** Shade and belly are mixed from the body colour, so the frog follows any theme that sets --frog. */
function palette(el: HTMLElement): Palette {
  const css = getComputedStyle(el)
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
  const body = v('--frog-body', v('--frog', '#5ed67e'))
  const c = rgb(body)
  return { ...PROPS, b: body, s: mix(c, [8, 52, 32], 0.3), l: mix(c, [255, 255, 240], 0.5), m: v('--text-3', v('--dim', '#8a948d')), a: v('--accent', body) }
}

const live = new Set<Frog>()
let timer = 0
let raf = 0

function wakeUp() {
  cancelAnimationFrame(raf)
  clearTimeout(timer)
  raf = requestAnimationFrame(run)
}
function run() {
  const now = performance.now()
  let wait = Infinity
  for (const f of live) wait = Math.min(wait, f.tick(now))
  cancelAnimationFrame(raf)
  clearTimeout(timer)
  if (wait === Infinity) return
  // requestAnimationFrame stops by itself while the page is hidden, so a hidden frog costs nothing.
  if (wait < 20) raf = requestAnimationFrame(run)
  else timer = window.setTimeout(() => (raf = requestAnimationFrame(run)), wait - 8)
}

/** The theme may have changed under it. */
export function repaintFrogs() {
  for (const f of live) f.recolour()
  wakeUp()
}

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => requestAnimationFrame(repaintFrogs))
new MutationObserver(() => requestAnimationFrame(repaintFrogs)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette', 'data-accent', 'data-mode', 'class', 'style'] })
reduced.addEventListener('change', repaintFrogs)

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const f = [...live].find((x) => x.el === e.target)
    if (f) f.visible = e.isIntersecting
  }
  wakeUp()
}, { rootMargin: '80px' })

export class Frog {
  readonly el: HTMLElement
  readonly brain: Brain
  visible = true
  private canvas = document.createElement('canvas')
  private ctx = this.canvas.getContext('2d')!
  private cell = 0
  private dpr = 0
  private colours: Palette | null = null
  private attached = false
  private last = ''

  /** `size` is the width to aim for; it snaps so that every art pixel is a whole number of screen pixels. */
  constructor(private size: number, state: FrogState = 'idle', opts: { el?: HTMLElement; intro?: ClipName } = {}) {
    this.el = opts.el ?? document.createElement('div')
    this.el.classList.add('frog')
    this.el.setAttribute('aria-hidden', 'true')
    this.el.append(this.canvas)
    this.el.addEventListener('click', () => this.poke())
    const now = performance.now()
    this.brain = new Brain(state, now)
    if (opts.intro && !reduced.matches) this.brain.play(opts.intro, now)
    this.join()
    this.tick(now)
  }

  set(state: FrogState) {
    this.brain.set(state, performance.now())
    this.join()
  }
  play(clip: ClipName) {
    if (reduced.matches) return
    this.brain.play(clip, performance.now())
    this.join()
  }
  poke() {
    if (reduced.matches) return
    this.brain.poke(performance.now())
    this.join()
  }
  look(gaze: [number, number] | null) {
    const g = this.brain.gaze
    if (g?.[0] === gaze?.[0] && g?.[1] === gaze?.[1]) return
    this.brain.gaze = gaze
    this.join()
  }
  recolour() {
    this.colours = null
    this.last = ''
  }
  resize(size: number) {
    this.size = size
    this.dpr = 0
    this.join()
  }

  /** Back on the page (the status line takes its frog on and off), so back on the clock. */
  private join() {
    if (!live.has(this)) {
      live.add(this)
      this.attached = false
      this.visible = true
      this.colours = null
      seen.observe(this.el)
    }
    wakeUp()
  }

  private fit() {
    const dpr = window.devicePixelRatio || 1
    if (dpr === this.dpr) return
    this.dpr = dpr
    this.cell = Math.max(1, Math.round((this.size * dpr) / BOX.w))
    const u = this.cell / dpr
    this.canvas.width = W * this.cell
    this.canvas.height = H * this.cell
    Object.assign(this.el.style, { width: `${BOX.w * u}px`, height: `${BOX.h * u}px` })
    Object.assign(this.canvas.style, { width: `${W * u}px`, height: `${H * u}px`, left: `${-(CX - (BOX.w - 1) / 2) * u}px`, top: `${(BOX.h - 1 - GROUND) * u}px` })
    this.last = ''
  }

  /** Draws what is due and says how long until something changes. */
  tick(now: number): number {
    if (this.el.isConnected) {
      if (!this.attached) this.recolour() // only now can the theme's colours be read
      this.attached = true
    } else if (this.attached) {
      live.delete(this)
      seen.unobserve(this.el)
      return Infinity
    }
    if (!this.visible) return Infinity
    this.fit()
    const still = reduced.matches
    const { pose, wait } = still ? { pose: this.brain.stillPose(), wait: Infinity } : this.brain.at(now)
    const key = JSON.stringify(pose)
    if (key !== this.last) {
      this.last = key
      this.paint(pose)
    }
    return wait
  }

  private paint(p: Pose) {
    const { ctx, cell } = this
    const c = (this.colours ??= palette(this.el.isConnected ? this.el : document.documentElement))
    const art: Drawn = draw(p)
    const dx = Math.round(p.x * cell)
    const dy = Math.round(p.y * cell)
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    const layer = (buf: Cell[], ox: number, oy: number) => {
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; ) {
          const ink = buf[y * W + x]
          let n = 1
          while (x + n < W && buf[y * W + x + n] === ink) n++
          if (ink) {
            ctx.fillStyle = c[ink]
            ctx.fillRect(x * cell + ox, y * cell + oy, n * cell, cell)
          }
          x += n
        }
    }
    layer(art.back, 0, 0)
    layer(art.figure, dx, dy)
    layer(art.front, 0, 0)
  }
}
