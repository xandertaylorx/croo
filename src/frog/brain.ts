/**
 * Decides what the frog is doing from moment to moment: which clip belongs to a state, the odd moments between,
 * and when it nods off. No DOM: ask it for a pose at a time and it answers.
 */
import { CLIPS, type Clip, type ClipName } from './clips.js'
import { pose, type Pose } from './rig.js'

export type FrogState = 'idle' | 'thinking' | 'reading' | 'searching' | 'typing' | 'running' | 'browsing' | 'working' | 'waiting' | 'happy' | 'oops' | 'loading' | 'sleeping'

interface Act {
  /** Plays once on the way in; one is picked if there are several. */
  enter?: ClipName[]
  /** Repeats for as long as the state lasts. Without one the frog sits and breathes. */
  loop?: ClipName
  /** Now and then, instead of the loop: [weight, clip]. */
  extras?: [number, ClipName][]
  /** Time between extras, in ms. */
  every?: [number, number]
  /** Extras that only turn up once the state has lasted a while. */
  long?: ClipName[]
  /** What it looks like with motion turned off. */
  still: [ClipName, number] | null
}

export const ACTS: Record<FrogState, Act> = {
  idle: {
    extras: [[26, 'lookAround'], [18, 'croak'], [12, 'doubleBlink'], [10, 'hop'], [8, 'fly'], [8, 'flyLeft'], [6, 'yawn'], [5, 'tea'], [4, 'music'], [3, 'drizzle']],
    every: [2600, 6500],
    still: null,
  },
  thinking: { loop: 'think', extras: [[1, 'idea']], every: [9000, 16000], long: ['tea'], still: ['think', 3] },
  reading: { loop: 'read', still: ['read', 1] },
  searching: { loop: 'search', still: ['search', 0] },
  typing: { loop: 'type', still: ['type', 0] },
  running: { loop: 'run', long: ['lift'], every: [14000, 22000], still: ['run', 0] },
  browsing: { loop: 'surf', still: ['surf', 0] },
  working: { loop: 'build', long: ['lift'], every: [14000, 22000], still: ['build', 0] },
  waiting: { loop: 'raise', extras: [[1, 'tap']], every: [5000, 9000], still: ['raise', 0] },
  happy: { enter: ['cheer', 'cheer', 'flagWave', 'dance'], still: ['love', 5] },
  oops: { enter: ['fail'], loop: 'slump', still: ['slump', 0] },
  loading: { loop: 'load', still: null },
  sleeping: { enter: ['nod'], loop: 'sleep', still: ['sleep', 1] },
}

/** What clicking it does, in turn. */
const TRICKS: ClipName[] = ['wave', 'bighop', 'love', 'croak', 'dance', 'fly', 'lift', 'music']

const SLEEP_AFTER = 45_000
/** "A while", for the `long` extras. */
const LONG = 20_000
/** Tool calls can come and go in a blink; hold each pose long enough to be seen. */
const DWELL = 700
const URGENT: FrogState[] = ['waiting', 'happy', 'oops', 'idle']

export class Brain {
  state: FrogState
  /** Somewhere to look while it has nothing better to do (the pointer, say). */
  gaze: [number, number] | null = null
  /** Set to keep it awake however long it is left alone. */
  insomnia = false
  /** The last state asked for. A finished celebration turns to idle by itself; asking for it again is not a new one. */
  private asked: FrogState
  private since: number
  private lastWake: number
  private clip: Clip = []
  private clipName: ClipName | null = null
  private i = 0
  private start: number
  private extraAt = Infinity
  private blinkAt: number
  private wanted: FrogState | null = null
  private trick = 0

  constructor(state: FrogState, now: number, private random: () => number = Math.random) {
    this.state = this.asked = state
    this.since = this.lastWake = this.start = now
    this.blinkAt = now + this.between(1500, 3500)
    this.enter(state, now, false)
  }

  private between(a: number, b: number) {
    return a + this.random() * (b - a)
  }

  set(state: FrogState, now: number) {
    if (state === this.asked) return
    this.asked = state
    this.lastWake = now
    if (state === this.state) {
      this.wanted = null
      return
    }
    if (!URGENT.includes(state) && now - this.since < DWELL) {
      this.wanted = state
      return
    }
    this.enter(state, now, true)
  }

  /** Plays a clip once, then goes back to whatever it was doing. */
  play(name: ClipName, now: number) {
    this.clipName = name
    this.clip = CLIPS[name]
    this.i = 0
    this.start = now
  }

  /** Prod it. Asleep, it wakes with a start; otherwise it does a trick. */
  poke(now: number) {
    const asleep = this.clipName === 'sleep' || this.clipName === 'nod'
    this.lastWake = now
    if (this.state === 'sleeping') this.state = 'idle'
    this.play(asleep ? 'wake' : TRICKS[this.trick++ % TRICKS.length], now)
    this.planExtra(now)
  }

  private enter(state: FrogState, now: number, moving: boolean) {
    const asleep = this.clipName === 'sleep'
    this.state = state
    this.since = this.lastWake = now
    this.wanted = null
    this.planExtra(now)
    const { enter } = ACTS[state]
    const first = enter ? enter[Math.floor(this.random() * enter.length) % enter.length] : null
    this.clipName = first
    // A quick dip covers the change of pose and props; woken up, it starts first.
    this.clip = [...(asleep && state !== 'sleeping' ? CLIPS.wake : []), ...(moving ? ([[70, { sq: 1, eyes: 'blink' }]] as Clip) : []), ...(first ? CLIPS[first] : [])]
    this.i = 0
    this.start = now
    if (!this.clip.length) this.next(now)
  }

  private planExtra(now: number) {
    const { every, extras, long } = ACTS[this.state]
    this.extraAt = every && (extras || long) ? now + this.between(...every) : Infinity
  }

  /** The last clip is over: what now? */
  private next(now: number) {
    const act = ACTS[this.state]
    if (this.state === 'happy') return this.enter('idle', now, false)
    if (this.state === 'idle' && !this.insomnia && now - this.lastWake > SLEEP_AFTER) {
      const dozing = this.clipName === 'nod' || this.clipName === 'sleep'
      return this.play(dozing ? 'sleep' : 'nod', now)
    }
    if (now >= this.extraAt) {
      const pool: [number, ClipName][] = [...(act.extras ?? []), ...(now - this.since > LONG ? (act.long ?? []).map((c): [number, ClipName] => [1, c]) : [])]
      this.planExtra(now)
      let n = this.random() * pool.reduce((a, [w]) => a + w, 0)
      for (const [w, name] of pool) if ((n -= w) <= 0) return this.play(name, now)
    }
    if (act.loop) return this.play(act.loop, now)
    this.clip = []
    this.clipName = null
  }

  /** The pose right now, and how long until it changes (0: it is moving, ask again next frame). */
  at(now: number): { pose: Pose; wait: number } {
    if (this.wanted && now - this.since >= DWELL) this.enter(this.wanted, now, true)
    // After a long pause (a hidden window) carry on from here instead of racing through what was missed.
    if (this.clip.length && now - this.start > 4000) this.start = now

    for (let guard = 0; guard < 200; guard++) {
      if (!this.clip.length) {
        const sleepy = this.state === 'idle' && !this.insomnia && now - this.lastWake > SLEEP_AFTER
        if (now < this.extraAt && !sleepy) return this.rest(now)
        this.next(now)
        if (!this.clip.length) return this.rest(now)
      }
      const [ms] = this.clip[this.i]
      if (now - this.start < ms) break
      this.start += ms
      if (++this.i >= this.clip.length) this.next(this.start)
      if (!this.clip.length) return this.rest(now)
    }

    const [ms, over, ease] = this.clip[this.i]
    const p = pose(over)
    const left = ms - (now - this.start)
    if (!ease) return { pose: p, wait: left }
    const from = this.i ? this.clip[this.i - 1][1] : this.clip[this.clip.length - 1][1]
    const t = Math.min(1, Math.max(0, (now - this.start) / ms))
    const e = ease === 'out' ? 1 - (1 - t) ** 2 : ease === 'in' ? t * t : t * t * (3 - 2 * t)
    p.x = (from.x ?? 0) + (p.x - (from.x ?? 0)) * e
    p.y = (from.y ?? 0) + (p.y - (from.y ?? 0)) * e
    return { pose: p, wait: 0 }
  }

  /** Sitting still, which is never quite still: it breathes and blinks. */
  private rest(now: number): { pose: Pose; wait: number } {
    const BREATH = 3200
    const IN = 1100
    const t = (now - this.since) % BREATH
    const p = pose({ sq: t > BREATH - IN ? 1 : 0, look: this.gaze ?? [0, 0] })
    let wait = t > BREATH - IN ? BREATH - t : BREATH - IN - t
    const b = now - this.blinkAt
    if (b >= 190) this.blinkAt = now + this.between(2200, 5200)
    else if (b >= 0) {
      p.eyes = b >= 60 && b < 140 ? 'blink' : 'half'
      wait = Math.min(wait, b < 60 ? 60 - b : b < 140 ? 140 - b : 190 - b)
    } else wait = Math.min(wait, -b)
    return { pose: p, wait: Math.max(1, Math.min(wait, this.extraAt - now)) }
  }

  /** One well-chosen pose for people who prefer no motion. */
  stillPose(): Pose {
    const still = ACTS[this.wanted ?? this.state].still
    return still ? { ...pose(CLIPS[still[0]][still[1]][1]), x: 0, y: 0 } : pose()
  }
}
