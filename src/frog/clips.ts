/**
 * Everything the frog can do. A clip is a list of held poses, like a hand-drawn animation: how long each one is
 * held is what gives it weight, so frames are never evenly spaced. Hops add smooth travel on top, slow at the
 * peak and quick on the way down, with a crouch before and a squash after.
 */
import type { Dot, Hand, Ink, Pose, Stamp } from './rig.js'

/** How the figure travels from the last frame's position to this one's. Without it, it is simply there. */
export type Ease = 'out' | 'in' | 'both'
export type Frame = [ms: number, over: Partial<Pose>, ease?: Ease]
export type Clip = Frame[]

const UP: Hand = [2, -5]
const OUT: Hand = [3, -1]
const both = (h: Hand): [Hand, Hand] => [h, h]

/** Adds the same details to every frame of a clip. */
const wearing = (over: Partial<Pose>, clip: Clip): Clip => clip.map(([ms, p, e]) => (e ? [ms, { ...over, ...p }, e] : [ms, { ...over, ...p }]))
const times = (n: number, clip: Clip): Clip => Array.from({ length: n }, () => clip).flat()

/** Crouch, spring, hang, drop, squash, settle. */
export function hop(height: number, air: Partial<Pose> = {}, ground: Partial<Pose> = {}): Clip {
  const t = 90 + height * 16
  return [
    [70, { ...ground, sq: 1 }],
    [90, { ...ground, sq: 2 }],
    [t, { arms: both([1, 4]), ...air, sq: -1, feet: 'air', y: -height }, 'out'],
    [70, { arms: both(OUT), ...air, feet: 'air', y: -height }],
    [Math.round(t * 0.7), { arms: both(OUT), ...air, feet: 'air', y: 0 }, 'in'],
    [80, { ...ground, sq: 2 }],
    [70, { ...ground, sq: 1 }],
    [60, { ...ground, sq: -1 }],
    [90, { ...ground }],
  ]
}

// ---------- loose pixels ----------

/** Confetti thrown from above the head: up fast, spread, drift down and thin out. `k` is the step, 0 to 11. */
function confetti(k: number, seed = 0): Dot[] {
  const inks: Ink[] = ['y', 'u', 'p', 'a', 'r']
  const out: Dot[] = []
  for (let i = 0; i < 16; i++) {
    const r = ((i * 37 + seed * 53) % 17) / 17
    const vx = (i - 7.5) * 0.24 + (r - 0.5) * 0.5
    const x = Math.round(vx * (k + 1.5))
    const y = Math.round(-18 - (1.7 + r * 1.1) * k + 0.24 * k * k)
    if (k > 7 && (i + k) % 3 === 0) continue
    if (y < 0 && y > -27) out.push([inks[i % inks.length], x, y])
  }
  return out
}
/** Sparks off a struck block. */
const sparks = (k: number): Dot[] =>
  k > 2
    ? []
    : ([[-1, -1], [-1, 0.2], [0, -1.4], [1, -1], [1, 0.1]] as const).map(([x, y]) => ['y', 13 + Math.round(x * (2 + k * 1.5)), -3 + Math.round(y * (1 + k * 1.4))] as Dot)
/** Characters drifting up off a keyboard. */
const bits = (k: number): Dot[] =>
  [0, 1, 2, 3].flatMap((i): Dot[] => {
    const age = (k + i * 3) % 12
    const x = [-11, 11, -13, 13][i]
    return age > 7 ? [] : [[age > 5 ? 'm' : 'a', x, -3 - age], ...(i % 2 ? [[age > 5 ? 'm' : 'a', x + 1, -3 - age] as Dot] : [])]
  })
const rain = (k: number): Dot[] =>
  [-18, -14, 14, 17, 12, -12, 19].flatMap((x, i): Dot[] => {
    const y = -24 + ((k * 3 + i * 7) % 25)
    return [['u', x, y], ['u', x, y - 1]]
  })
const wind = (k: number): Dot[] =>
  [[-13, -2], [-14, -6], [-12, -9]].flatMap(([x, y], i): Dot[] => {
    const d = (k * 2 + i * 3) % 7
    return [['m', x - d, y], ['m', x - d - 1, y], ...(i ? [] : [['m', x - d - 2, y] as Dot])]
  })

// ---------- at rest ----------

export const blink: Clip = [[60, { eyes: 'half' }], [80, { eyes: 'blink' }], [50, { eyes: 'half' }]]
export const doubleBlink: Clip = [...blink, [110, {}], ...blink]

const lookAround: Clip = [
  [90, { eyes: 'blink' }],
  [620, { look: [-1, 0], lean: -1 }],
  [80, { eyes: 'blink' }],
  [760, { look: [1, 0], lean: 1 }],
  [80, { eyes: 'blink', lean: 1 }],
  [420, { look: [0, -1] }],
  [160, {}],
]

const croak: Clip = [
  [120, { mouth: 'small', sq: 1 }],
  [60, { mouth: 'small', puff: 1 }],
  [70, { mouth: 'small', puff: 2, eyes: 'half' }],
  [300, { mouth: 'small', puff: 3, eyes: 'closed' }],
  [60, { mouth: 'o', puff: 1 }],
  [180, { mouth: 'small' }],
  [60, { mouth: 'small', puff: 2, eyes: 'half' }],
  [380, { mouth: 'small', puff: 3, eyes: 'closed' }],
  [60, { mouth: 'o', puff: 1 }],
  [420, {}],
]

const wave: Clip = [
  [80, { sq: 1 }],
  [80, { arms: [null, [3, -2]] }],
  ...times(3, [
    [130, { arms: [null, [3, -6]], eyes: 'happy', mouth: 'grin', lean: -1 }],
    [130, { arms: [null, [5, -5]], eyes: 'happy', mouth: 'grin', lean: -1 }],
  ]),
  [90, { arms: [null, [3, -2]] }],
  [200, {}],
]

const yawn: Clip = [
  [300, { eyes: 'half', mouth: 'small' }],
  [140, { eyes: 'closed', mouth: 'o', sq: 1 }],
  [200, { eyes: 'closed', mouth: 'open', arms: both([2, -3]) }],
  [750, { eyes: 'tight', mouth: 'open', sq: -1, arms: both([2, -6]) }],
  [120, { eyes: 'closed', mouth: 'o', arms: both([3, -2]) }],
  [420, { eyes: 'half', mouth: 'small', sq: 1 }],
  ...blink,
  [200, {}],
]

const tea: Clip = [
  [100, { sq: 1 }],
  ...times(3, [
    [260, { held: [['mug', 12, -2]], arms: [null, [2, 1]], front: [['steamA', 12, -8]] }],
    [260, { held: [['mug', 12, -2]], arms: [null, [2, 1]], front: [['steamB', 12, -8]] }],
  ]),
  [110, { held: [['mug', 8, -3]], arms: [null, [0, 1]], look: [1, 1] }],
  [110, { held: [['mug', 4, -3]], arms: [null, [-3, 1]], look: [0, 1] }],
  [900, { held: [['mug', 1, -2]], arms: [null, [-5, 1]], eyes: 'closed' }],
  [110, { held: [['mug', 5, -3]], arms: [null, [-3, 1]], eyes: 'happy' }],
  [900, { held: [['mug', 12, -2]], arms: [null, [2, 1]], eyes: 'happy' }],
  [120, { sq: 1 }],
]

const beat = (n: Stamp[], lean: number, sq: 0 | 1): Frame => [210, { worn: [['phones', 0, -9]], held: [['cup', -8 + lean, -3 + sq], ['cup', 8 + lean, -3 + sq]], eyes: 'closed', lean, sq, front: n }]
const music: Clip = times(2, [
  beat([['note', 13, -11]], -1, 0),
  beat([['note', 13, -12]], -1, 1),
  beat([['note', 13, -13], ['note1', -13, -9]], 1, 0),
  beat([['note1', -13, -10]], 1, 1),
  beat([['note1', -13, -11]], -1, 0),
  beat([['note1', -13, -12], ['note', 14, -9]], -1, 1),
  beat([['note', 14, -10]], 1, 0),
  beat([['note', 14, -11]], 1, 1),
])

const drizzle: Clip = [
  [300, { look: [0, -1], dots: rain(0) }],
  [120, { eyes: 'tight', mouth: 'flat', dots: rain(1), sq: 1 }],
  ...Array.from({ length: 22 }, (_, k): Frame => [
    90,
    { worn: [['leaf', 1, -8]], arms: [null, [1, -4]], dots: rain(k + 2).filter(([, x, y]) => Math.abs(x) > 11 || y < -18), eyes: k > 14 ? 'happy' : 'open', look: [k < 8 ? 1 : -1, -1] },
  ]),
  [300, { look: [0, -1] }],
  [200, {}],
]

/** A fly zigzags in, the frog tracks it, strikes, and is very pleased with itself. `side` is where it comes from. */
export function flyCatch(side: -1 | 1 = 1): Clip {
  const path: [number, number][] = [[18, -14], [15, -11], [17, -17], [12, -15], [14, -12], [11, -13], [12, -15], [11, -14]]
  const gaze = (x: number): [number, number] => [x * side > 4 ? 1 : -1, -1]
  const frames: Clip = path.map(([x, y], i) => [i === path.length - 1 ? 260 : 120, { front: [[i % 2 ? 'flyA' : 'flyB', x * side, y]], look: gaze(x), mouth: 'small' }])
  return [
    ...frames,
    [130, { front: [['flyA', 11 * side, -14]], look: gaze(11), mouth: 'small', sq: 1 }],
    [50, { front: [['flyB', 11 * side, -14]], tongue: [6 * side, -9], mouth: 'open', sq: -1, eyes: 'wide' }],
    [110, { tongue: [11 * side, -14], mouth: 'open', sq: -1, eyes: 'wide' }],
    [50, { tongue: [5 * side, -8], mouth: 'open', eyes: 'tight' }],
    [160, { eyes: 'tight', mouth: 'flat', sq: 1 }],
    [130, { eyes: 'closed', mouth: 'wobble' }],
    [130, { eyes: 'closed', mouth: 'flat', sq: 1 }],
    [130, { eyes: 'closed', mouth: 'wobble' }],
    [700, { eyes: 'happy', mouth: 'smile' }],
    [100, {}],
  ]
}

// ---------- working ----------

/** Chin in hand, eyes up, a thought building above. */
const think: Clip = [0, 1, 2, 3, 3].map((n, i): Frame => [
  i === 4 ? 520 : 300,
  {
    look: [i < 3 ? 1 : 0, -1],
    mouth: 'flat',
    arms: [null, [-4, 0]],
    lift: [i % 2 ? 1 : 0, 0],
    front: ([['dot', 9, -12], ['dot', 12, -14], ['dot', 15, -16]] as Stamp[]).slice(0, n),
  },
])
const idea: Clip = [
  [140, { eyes: 'blink', mouth: 'flat', arms: [null, [-4, 0]] }],
  [90, { sq: 1, eyes: 'wide', mouth: 'o' }],
  [90, { sq: 2, eyes: 'wide', mouth: 'o' }],
  [150, { sq: -1, eyes: 'wide', mouth: 'open', arms: [null, [2, -6]], feet: 'air', y: -2, front: [['bulb', 0, -13]] }, 'out'],
  [110, { eyes: 'wide', mouth: 'open', arms: [null, [2, -6]], y: 0, front: [['bulb', 0, -13]] }, 'in'],
  ...times(2, [
    [170, { eyes: 'happy', mouth: 'grin', arms: [null, [2, -6]], front: [['bulb', 0, -13]], dots: [['y', -5, -17], ['y', 5, -17], ['y', -4, -21], ['y', 4, -21]] }],
    [170, { eyes: 'happy', mouth: 'grin', arms: [null, [2, -6]], front: [['bulb', 0, -13]], dots: [['y', -6, -17], ['y', 6, -17], ['y', -5, -22], ['y', 5, -22]] }],
  ]),
  [120, { sq: 1 }],
]

const READ = { held: [['book', 0, 0]] as Stamp[], arms: both([0, 2]) }
const read: Clip = [
  ...wearing(READ, [
    [340, { look: [-1, 1] }],
    [300, { look: [0, 1] }],
    [300, { look: [1, 1] }],
    [90, { look: [0, 1] }],
    [320, { look: [-1, 1] }],
    [300, { look: [0, 1] }],
    [360, { look: [1, 1] }],
    [80, { eyes: 'blink' }],
  ]),
  // turn the page
  [90, { held: [['book', 0, 0], ['page1', 4, -4]], arms: [[0, 2], [-1, 0]], look: [1, 1] }],
  [80, { held: [['book', 0, 0], ['page2', 0, -5]], arms: [[0, 2], [-5, -1]], look: [0, 1] }],
  [80, { held: [['book', 0, 0], ['page3', -4, -4]], arms: both([0, 2]), look: [-1, 1] }],
]

const search: Clip = [
  [420, { held: [['lens', 6, -1]], arms: [null, [2, 1]], look: [0, 0], mouth: 'small' }],
  [340, { held: [['lensL', 6, -1]], arms: [null, [2, 1]], look: [-1, 0], mouth: 'small' }],
  [420, { held: [['lens', 6, -1]], arms: [null, [2, 1]], look: [1, 0], mouth: 'small' }],
  [80, { held: [['lens', 6, 0]], arms: [null, [2, 2]], mouth: 'small', sq: 1 }],
  [110, { held: [['lens', 7, -1]], arms: [null, [3, 1]], look: [1, 0], mouth: 'small', lean: 1, lift: [1, 0] }],
  [420, { held: [['lens', 7, -1]], arms: [null, [3, 1]], look: [1, 0], mouth: 'o', lean: 1 }],
  [80, { held: [['lens', 6, 0]], arms: [null, [2, 2]], mouth: 'small', sq: 1 }],
  [110, { held: [['lensL', 5, -1]], arms: [null, [1, 1]], look: [-1, 0], mouth: 'small', lean: -1, lift: [0, 1] }],
  [420, { held: [['lensL', 5, -1]], arms: [null, [1, 1]], look: [-1, 0], mouth: 'small', lean: -1 }],
]

const type: Clip = [
  ...Array.from({ length: 16 }, (_, k): Frame => [
    [75, 95, 75, 85][k % 4],
    { held: [['laptop', 0, 0]], arms: k % 2 ? [[0, 1], [0, 3]] : [[0, 3], [0, 1]], look: [[-1, 0, 1, 0][(k >> 2) % 4], 1], dots: bits(k) },
  ]),
  // stop, check the work, carry on
  [360, { held: [['laptop', 0, 0]], arms: both([0, 2]), look: [0, 0], dots: bits(16) }],
  [80, { held: [['laptop', 0, 0]], arms: both([0, 2]), eyes: 'blink', dots: bits(17) }],
]

/** Running a command: running. */
const run: Clip = Array.from({ length: 8 }, (_, k): Frame => {
  const step = k % 4
  const over: Partial<Pose> = { look: [1, 0], lean: 1, mouth: 'small', dots: wind(k), held: [['band', 1, step === 1 || step === 3 ? -5 : -6]] }
  if (step === 0) return [80, { ...over, lift: [0, 2], arms: [[1, 0], [2, 3]], y: 0 }, 'in']
  if (step === 1) return [80, { ...over, lift: [0, 1], arms: [[2, 1], [2, 2]], sq: 1 }]
  if (step === 2) return [80, { ...over, lift: [2, 0], arms: [[2, 3], [1, 0]], y: -2 }, 'out']
  return [80, { ...over, lift: [1, 0], arms: [[2, 2], [2, 1]], sq: 1, y: 0 }, 'in']
})

/** Off on the web: surfing. */
const surf: Clip = Array.from({ length: 12 }, (_, k): Frame => {
  const t = (k / 12) * Math.PI * 2
  const y = -3 + Math.round(Math.sin(t) * 1.4)
  const lean = Math.round(Math.cos(t))
  const sea = Array.from({ length: 29 }, (_, i): Dot[] => {
    const x = i - 14
    const top = -2 + Math.round(Math.sin((x + k * 3) * 0.35) * 1.2)
    return Array.from({ length: 3 - top }, (_, j): Dot => [j === 0 && (x + k * 3) % 9 < 4 ? 'w' : 'u', x, top + j]).filter(([, x, y]) => Math.abs(x) < 15 - Math.max(0, y) * 3)
  }).flat()
  return [100, { y, lean, look: [1, 0], mouth: k > 5 ? 'grin' : 'smile', arms: [[4, -1 - lean], [4, -1 + lean]], worn: [['board', -lean, 2]], dots: sea }, 'both']
})

/** Any other work: hammering. */
const build: Clip = [
  [260, { held: [['hammerUp', 11, -9]], arms: [null, [2, -5]], front: [['block', 14, 0]], look: [1, 0], mouth: 'flat' }],
  [90, { held: [['hammerUp', 10, -10]], arms: [null, [1, -6]], front: [['block', 14, 0]], look: [1, 0], mouth: 'small', sq: -1 }],
  ...[0, 1, 2].map((k): Frame => [k ? 70 : 60, { held: [['hammerDown', 13, -2]], arms: [null, [2, 0]], front: [['blockHit', 14, 0]], look: [1, 0], mouth: 'flat', eyes: 'blink', sq: 1, dots: sparks(k) }]),
  [110, { held: [['hammerDown', 13, -4]], arms: [null, [2, -2]], front: [['block', 14, 0]], look: [1, 0], mouth: 'flat' }],
]

/** For the long ones: a set of presses, slow at the top where it is heavy. */
const lift: Clip = [
  [300, { held: [['bell', 0, 0]], arms: both([1, 3]), sq: 1, look: [0, 1], mouth: 'flat' }],
  [130, { held: [['bell', 0, 0]], arms: both([1, 3]), sq: 2, eyes: 'tight', mouth: 'flat' }],
  ...times(2, [
    [90, { held: [['bell', 0, -5]], arms: both([1, -1]), sq: 1, eyes: 'tight', mouth: 'wobble' }],
    [120, { held: [['bell', 0, -9]], arms: both([1, -5]), eyes: 'tight', mouth: 'wobble' }],
    [100, { held: [['bell', 0, -11]], arms: both([1, -7]), sq: -1, eyes: 'tight', mouth: 'wobble' }],
    [420, { held: [['bell', 0, -10]], arms: both([1, -6]), eyes: 'tight', mouth: 'grin', front: [['sweat', 13, -8]] }],
    [110, { held: [['bell', 0, -5]], arms: both([1, -1]), sq: 1, eyes: 'blink', mouth: 'o' }],
    [240, { held: [['bell', 0, -5]], arms: both([1, -1]), sq: 1, mouth: 'o' }],
  ]),
  [90, { held: [['bell', 0, 0]], arms: both([1, 3]), sq: 2, eyes: 'blink', mouth: 'o', front: [['dustA', -14, 0], ['dustA', 14, 0]] }],
  [110, { held: [['bell', 0, 0]], arms: both([1, 3]), sq: 1, mouth: 'o', front: [['dustB', -16, -1], ['dustB', 16, -1]] }],
  [500, { held: [['bell', 0, 0]], arms: both([1, 3]), eyes: 'happy', mouth: 'grin' }],
]

// ---------- waiting ----------

const ASK: Partial<Pose> = { front: [['ask', 14, -12]], mouth: 'small' }
/** Hand up, politely. */
const raise: Clip = [
  [420, { ...ASK, arms: [null, [2, -5]] }],
  [170, { ...ASK, arms: [null, [3, -5]], front: [['ask', 14, -13]] }],
  [170, { ...ASK, arms: [null, [2, -6]], front: [['ask', 14, -13]] }],
  [170, { ...ASK, arms: [null, [3, -5]] }],
  [520, { ...ASK, arms: [null, [2, -5]] }],
  [80, { ...ASK, arms: [null, [2, -5]], eyes: 'blink' }],
]
/** Then a foot starts tapping. */
const tap: Clip = [
  [300, { ...ASK, look: [1, 0] }],
  ...times(3, [
    [130, { ...ASK, look: [1, 0], lift: [0, 1] }],
    [130, { ...ASK, look: [1, 0] }],
  ]),
  [420, { ...ASK, look: [-1, 0] }],
  [80, { ...ASK, eyes: 'blink' }],
]

// ---------- how it went ----------

const JOY: Partial<Pose> = { eyes: 'happy', mouth: 'grin' }
/** Confetti leaves the hands at the top of the jump, not before. */
const cheer: Clip = (() => {
  const jump = hop(7, { ...JOY, arms: both(UP) }, JOY)
  const after: Clip = [...hop(3, { ...JOY, arms: both(UP) }, JOY), [160, { ...JOY, arms: both(UP) }], [160, { ...JOY, arms: both([3, -4]) }], [160, { ...JOY, arms: both(UP) }], [400, JOY]]
  let k = 0
  return [...jump.slice(0, 3), ...[...jump.slice(3), ...after].map(([ms, p, e]): Frame => (e ? [ms, { ...p, dots: k < 13 ? confetti(k++) : [] }, e] : [ms, { ...p, dots: k < 13 ? confetti(k++) : [] }]))]
})()

const FLAG: [name: string, hand: Hand][] = [['flag0', [1, -5]], ['flag1', [2, -5]], ['flag2', [3, -5]], ['flag3', [2, -6]]]
const flagWave: Clip = [
  [90, { sq: 1 }],
  [80, { sq: 2, ...JOY }],
  ...times(3, FLAG.map(([name, hand], i): Frame => [120, { ...JOY, lean: [0, -1, -1, 0][i], arms: [[1, [1, 0, 0, 1][i]], hand], held: [[name, 7 + hand[0] + 5, -7 + (i === 3 ? -1 : 0)]] }])),
  [120, { sq: 1, ...JOY }],
]

const dance: Clip = times(3, [
  [150, { ...JOY, lean: -1, arms: [[3, -4], [1, 2]], lift: [0, 1] }],
  [110, { ...JOY, sq: 1, arms: both([2, 0]) }],
  [150, { ...JOY, lean: 1, arms: [[1, 2], [3, -4]], lift: [1, 0] }],
  [110, { ...JOY, sq: 1, arms: both([2, 0]) }],
])

const love: Clip = [
  ...[0, 1, 2, 3].map((k): Frame => [k ? 150 : 110, { ...JOY, sq: k ? 0 : 1, arms: k > 1 ? [[-4, 1], [-4, 1]] : both([0, 2]), front: [['heart', 0, -11 - k]] }]),
  ...times(2, [
    [200, { ...JOY, arms: [[-4, 1], [-4, 1]], front: [['heart', 0, -15]], lean: -1 }],
    [200, { ...JOY, arms: [[-4, 1], [-4, 1]], front: [['heart', 0, -14]], lean: 1 }],
  ]),
]

const fail: Clip = [
  [90, { eyes: 'wide', mouth: 'o', sq: -1 }],
  ...times(3, [
    [70, { eyes: 'tight', mouth: 'wobble', x: -1 }],
    [70, { eyes: 'tight', mouth: 'wobble', x: 1 }],
  ]),
  [130, { eyes: 'tight', mouth: 'frown', sq: 2 }],
]
const slump: Clip = [
  [700, { eyes: 'half', mouth: 'frown', sq: 1, look: [0, 1], front: [['sweat', 12, -8]] }],
  [160, { eyes: 'half', mouth: 'frown', sq: 1, look: [0, 1], front: [['sweat', 12, -7]] }],
  [160, { eyes: 'half', mouth: 'frown', sq: 1, look: [0, 1], front: [['sweat', 12, -5]] }],
  [80, { eyes: 'blink', mouth: 'frown', sq: 1 }],
  [900, { eyes: 'half', mouth: 'frown', sq: 1, look: [-1, 1] }],
]

// ---------- coming, going and sleeping ----------

const DOZE: Partial<Pose> = { eyes: 'closed', mouth: 'small', sq: 1 }
const nod: Clip = [
  [700, { eyes: 'half', mouth: 'small' }],
  [300, { eyes: 'closed', mouth: 'small' }],
  [200, { eyes: 'closed', mouth: 'small', sq: 1 }],
  [140, { eyes: 'wide', mouth: 'small' }],
  [500, { eyes: 'half', mouth: 'small' }],
  [500, DOZE],
]
const sleep: Clip = [
  [520, { ...DOZE, front: [['zz', 10, -11]] }],
  [520, { ...DOZE, front: [['zz', 11, -12], ['z', 15, -16]] }],
  [520, { ...DOZE, sq: 2, front: [['z', 15, -17]] }],
  [520, { ...DOZE, sq: 2, front: [['zz', 10, -10]] }],
]
const wake: Clip = [[160, { eyes: 'half', sq: 1 }], ...blink, [120, { eyes: 'wide', mouth: 'o', sq: -1 }], [200, { eyes: 'wide', mouth: 'small' }]]

/** Drops in from above and sticks the landing. */
const arrive: Clip = [
  [1, { y: -24, sq: -1, feet: 'air', arms: both([2, -5]), eyes: 'wide', mouth: 'o' }],
  [340, { y: 0, sq: -1, feet: 'air', arms: both([2, -5]), eyes: 'wide', mouth: 'o' }, 'in'],
  [100, { sq: 2, eyes: 'tight', mouth: 'flat', front: [['dustA', -13, 0], ['dustA', 13, 0]] }],
  [90, { sq: 1, eyes: 'tight', mouth: 'flat', front: [['dustB', -15, -1], ['dustB', 15, -1]] }],
  [80, { sq: -1 }],
  [260, {}],
  ...blink,
  [120, {}],
]

/** Getting there: hopping from lily pad to lily pad. The pads move, the frog stays put. */
const load: Clip = (() => {
  const ride = hop(5, { look: [1, 0] }, { look: [1, 0] })
  const gap = 26
  // The pads only move while the frog is off them.
  const travel = [0, 0, 8, 14, gap, gap, gap, gap, gap]
  return ride.map(([ms, p, e], i): Frame => {
    const d = travel[i] % gap
    const sink = p.sq === 2 && i > 4 ? 1 : 0
    const over: Partial<Pose> = { ...p, back: [['pad', -d, 2 + sink], ['pad', gap - d, 2], ['pad', -gap - d, 2]], y: (p.y ?? 0) + sink }
    return e ? [ms, over, e] : [i === ride.length - 1 ? 220 : ms, over]
  })
})()

export const CLIPS = {
  blink,
  doubleBlink,
  lookAround,
  croak,
  hop: hop(5),
  bighop: hop(8, { eyes: 'happy', mouth: 'grin', arms: both(UP) }),
  wave,
  yawn,
  tea,
  music,
  drizzle,
  fly: flyCatch(1),
  flyLeft: flyCatch(-1),
  think,
  idea,
  read,
  search,
  type,
  run,
  surf,
  build,
  lift,
  raise,
  tap,
  cheer,
  flagWave,
  dance,
  love,
  fail,
  slump,
  nod,
  sleep,
  wake,
  arrive,
  load,
} satisfies Record<string, Clip>
export type ClipName = keyof typeof CLIPS
