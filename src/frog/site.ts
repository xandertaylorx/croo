/**
 * The frog on the website: <croo-frog size="84" state="idle" intro="arrive"></croo-frog>.
 * Bundled to web/frog.js by scripts/make-frog.mjs, so the site runs the app's own frog.
 */
import { ACTS, type FrogState } from './brain.js'
import { CLIPS, type ClipName } from './clips.js'
import { Frog } from './frog.js'

const isState = (s: string | null): s is FrogState => !!s && s in ACTS
const isClip = (s: string | null): s is ClipName => !!s && s in CLIPS

class CrooFrog extends HTMLElement {
  static observedAttributes = ['state', 'size']
  frog?: Frog

  connectedCallback() {
    if (this.frog) return this.frog.resize(Number(this.getAttribute('size')) || 84)
    const state = this.getAttribute('state')
    const intro = this.getAttribute('intro')
    this.frog = new Frog(Number(this.getAttribute('size')) || 84, isState(state) ? state : 'idle', { el: this, intro: isClip(intro) ? intro : undefined })
  }
  attributeChangedCallback(name: string, _: string | null, value: string | null) {
    if (name === 'state' && isState(value)) this.frog?.set(value)
    if (name === 'size' && value) this.frog?.resize(Number(value))
  }
  play(clip: ClipName) {
    this.frog?.play(clip)
  }
  poke() {
    this.frog?.poke()
  }
  look(x: number, y: number) {
    this.frog?.look([x, y])
  }
  lookAhead() {
    this.frog?.look(null)
  }
}
customElements.define('croo-frog', CrooFrog)
