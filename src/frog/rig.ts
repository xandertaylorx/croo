/**
 * The frog's body: turns a pose into pixels. Pure, no DOM, so the app, the website, the icons and the tests all
 * draw the same frog.
 *
 * Two layers come out. The figure (body, arms, whatever it holds) moves as one when the frog hops; the scene
 * (thought bubbles, confetti, lily pads) stays where it is.
 */

/** b body, s shade, l belly, k ink, w white, m muted, a accent, r red, y yellow, u blue, p pink, g steel, G dark steel, n wood */
export type Ink = 'b' | 's' | 'l' | 'k' | 'w' | 'm' | 'a' | 'r' | 'y' | 'u' | 'p' | 'g' | 'G' | 'n'
export type Cell = Ink | ''

/** The scene, in grid pixels. The feet stand on row GROUND and the body is centred on column CX. */
export const W = 41
export const H = 30
export const CX = 20
export const GROUND = 26
/** The frog at rest, without its headroom: what a layout should reserve. */
export const BOX = { w: 21, h: 11 }

export type Eyes = 'open' | 'wide' | 'half' | 'blink' | 'closed' | 'happy' | 'tight'
export type Mouth = 'smile' | 'grin' | 'flat' | 'small' | 'open' | 'o' | 'frown' | 'wobble'
/** Where a hand is, from its shoulder: x outwards, y downwards. */
export type Hand = [x: number, y: number]
/** A sprite by name, its centre column from the middle of the frog and its bottom row from the ground. */
export type Stamp = [name: string, x: number, y: number]
/** One loose pixel, same origin. */
export type Dot = [ink: Ink, x: number, y: number]

export interface Pose {
  /** Offset of the whole figure. May be fractional: hops are smooth, poses are not. */
  x: number
  y: number
  /** -1 stretched, 0 at rest, 1 crouched, 2 squashed flat. */
  sq: -1 | 0 | 1 | 2
  /** Head shifted sideways over planted feet. */
  lean: number
  eyes: Eyes | [Eyes, Eyes]
  look: [number, number]
  mouth: Mouth
  /** Throat sac, 0 to 3. */
  puff: number
  /** Left and right hand; null rests it on the ground. */
  arms: [Hand | null, Hand | null]
  feet: 'sit' | 'air'
  /** Each foot lifted off the ground, for stepping. */
  lift: [number, number]
  /** Held in front of the body, moving with it. */
  held: Stamp[]
  /** Worn or carried behind the body, moving with it. */
  worn: Stamp[]
  /** In the scene, behind and in front of the frog. */
  back: Stamp[]
  front: Stamp[]
  dots: Dot[]
  /** The tip of the tongue, in scene coordinates from the middle of the frog and the ground. */
  tongue: [number, number] | null
}

export const REST: Pose = {
  x: 0,
  y: 0,
  sq: 0,
  lean: 0,
  eyes: 'open',
  look: [0, 0],
  mouth: 'smile',
  puff: 0,
  arms: [null, null],
  feet: 'sit',
  lift: [0, 0],
  held: [],
  worn: [],
  back: [],
  front: [],
  dots: [],
  tongue: null,
}

// ---------- props ----------

export const SPRITES: Record<string, string[]> = {
  laptop: ['.ggggggggggggg.', '.ggggggggggggg.', '.gggggwwwggggg.', '.gggggwwwggggg.', '.ggggggggggggg.', 'GGGGGGGGGGGGGGG'],
  book: ['.wwwwww.wwwwww.', 'uwwwwwwuwwwwwwu', 'uuuuuuuuuuuuuuu', 'uuuuuuukuuuuuuu', 'uuuuuuukuuuuuuu', 'uuuuuuukuuuuuuu'],
  page1: ['.....ww', '....www', '...www.', '..www..'],
  page2: ['ww', 'ww', 'ww', 'ww'],
  page3: ['ww.....', 'www....', '.www...', '..www..'],
  lens: ['.gggggg...', 'gwwwwwwg..', 'gwwkkwwg..', 'gwwkkkwg..', 'gwwkkkwg..', 'gwwwwwwg..', '.gggggg...', '......nn..', '.......nn.', '........nn'],
  lensL: ['.gggggg...', 'gwwwwwwg..', 'gwkkwwwg..', 'gwkkkwwg..', 'gwkkkwwg..', 'gwwwwwwg..', '.gggggg...', '......nn..', '.......nn.', '........nn'],
  bulb: ['.yyy.', 'yyyyy', 'ywyyy', 'yyyyy', '.yyy.', '.ggg.', '..g..'],
  ask: ['aaaa.', '...aa', '..aa.', '..a..', '.....', '..a..'],
  z: ['mmmm', '..m.', '.m..', 'mmmm'],
  zz: ['mmm', '.m.', 'mmm'],
  sweat: ['.u', 'uu', 'uu'],
  dot: ['mm', 'mm'],
  flyA: ['m.m', '.m.'],
  flyB: ['...', 'mmm'],
  note: ['.aaa', '.a.a', '.a.a', 'aaaa', 'aa..'],
  note1: ['..aa', '..a.', '..a.', 'aaa.', 'aaa.'],
  mug: ['nnnnn..', 'rrrrrrr', 'rrrrr.r', 'rrrrrrr', '.rrr...'],
  steamA: ['.m', 'm.', '.m'],
  steamB: ['m.', '.m', 'm.'],
  phones: ['...GGGGGGGGGGG...', '..G...........G..'],
  cup: ['rr', 'rr', 'rr', 'rr'],
  band: ['rrrrrrrrrrrrrrrrr'],
  bell: ['GG...............GG', 'GG...............GG', 'GGgggggggggggggggGG', 'GG...............GG', 'GG...............GG'],
  hammerUp: ['GGGGGG', 'GGGGGG', '..nn..', '..nn..', '..nn..', '..nn..'],
  hammerDown: ['....GG', '....GG', 'nnnnGG', 'nnnnGG', '....GG', '....GG'],
  block: ['aaaaa', 'aaaaa', 'aaaaa'],
  blockHit: ['aaaaaaa', 'aaaaaaa'],
  flag0: ['nyyyy.....', 'nyyyyyy...', 'nyyyyyyyyy', 'n.yyyyyyyy', 'n....yyyyy', 'n.........', 'n.........', 'n.........', 'n.........'],
  flag1: ['n...yyyy..', 'nyyyyyyyyy', 'nyyyyyyyyy', 'nyyyyyyyyy', 'nyyyy.....', 'n.........', 'n.........', 'n.........', 'n.........'],
  flag2: ['n.....yyyy', 'nyy..yyyyy', 'nyyyyyyyyy', 'nyyyyyyy..', 'n.yyyy....', 'n.........', 'n.........', 'n.........', 'n.........'],
  flag3: ['nyyy......', 'nyyyyy.yyy', 'nyyyyyyyyy', 'nyyyyyyyyy', 'n....yyyy.', 'n.........', 'n.........', 'n.........', 'n.........'],
  leaf: ['.......bbbbbbb.......', '...bbbbbbbbbbbbbbb...', '.bbbbbbbbbbbbbbbbbbb.', 'bbbbsbbbbbsbbbbbsbbbb', 'bb..................b', '..................s..', '..................s..', '..................s..'],
  pad: ['..sssssssssssssss..', 'bbbbbbbbbbbbbbbbbbb', '.sssssssssssssssss.'],
  board: ['..yyyyyyyyyyyyyyyyyyy..', 'yyyyyyyyyyyyyyyyyyyyyyy', '...nnnnnnnnnnnnnnnnn...'],
  heart: ['.r.r.', 'rrrrr', 'rrrrr', '.rrr.', '..r..'],
  dustA: ['m.', 'mm'],
  dustB: ['.m.', 'm.m'],
}

// ---------- body ----------

const set = (buf: Cell[], x: number, y: number, ink: Cell) => {
  if (x >= 0 && x < W && y >= 0 && y < H) buf[y * W + x] = ink
}
const at = (buf: Cell[], x: number, y: number): Cell => (x >= 0 && x < W && y >= 0 && y < H ? buf[y * W + x] : '')
const rect = (buf: Cell[], x: number, y: number, w: number, h: number, ink: Cell) => {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(buf, x + i, y + j, ink)
}

function stamp(buf: Cell[], [name, x, y]: Stamp) {
  const art = SPRITES[name]
  if (!art) throw new Error(`No frog prop called ${name}`)
  const left = CX + x - Math.floor(art[0].length / 2)
  const top = GROUND + y - art.length + 1
  art.forEach((row, j) => [...row].forEach((c, i) => c !== '.' && set(buf, left + i, top + j, c as Ink)))
}

/** A two-pixel-thick arm from the shoulder to the hand: body colour against the air, shaded across the body. */
function arm(buf: Cell[], body: Cell[], sx: number, sy: number, hx: number, hy: number) {
  const n = Math.max(Math.abs(hx - sx), Math.abs(hy - sy), 1)
  for (let i = 0; i <= n; i++) {
    const x = Math.round(sx + ((hx - sx) * i) / n)
    const y = Math.round(sy + ((hy - sy) * i) / n)
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) set(buf, x + a, y + b, at(body, x + a, y + b) ? 's' : 'b')
  }
}

function eye(buf: Cell[], kind: Eyes, left: number, top: number, [ex, ey]: [number, number], outer: -1 | 1) {
  // `left` is the bump's first column; a bump is six wide and the eye sits in its middle two.
  const x = left + 2 + ex
  const y = top + 1 + Math.max(0, ey)
  switch (kind) {
    case 'open':
      return rect(buf, x, y, 2, ey === 0 ? 3 : 2, 'k') // looking up or down shows less of it
    case 'wide':
      rect(buf, left + 1 + ex, top + 1, 4, 3, 'k')
      return set(buf, left + (ex > 0 ? 3 : 2) + ex, top + 1, 'w')
    case 'half':
      return rect(buf, x, top + 2, 2, 2, 'k')
    case 'blink':
      return rect(buf, x - (ex > 0 ? 1 : 0), top + 3, 3, 1, 'k')
    case 'closed':
      return rect(buf, left + 1, top + 3, 4, 1, 'k')
    case 'happy':
      rect(buf, left + 2, top + 1, 2, 1, 'k')
      set(buf, left + 1, top + 2, 'k')
      return set(buf, left + 4, top + 2, 'k')
    case 'tight': {
      // > < , pointing at the nose
      const tip = outer < 0 ? left + 3 : left + 2
      const tail = outer < 0 ? left + 1 : left + 4
      const mid = outer < 0 ? left + 2 : left + 3
      set(buf, tail, top + 1, 'k')
      set(buf, mid, top + 1, 'k')
      set(buf, tip, top + 2, 'k')
      set(buf, tail, top + 3, 'k')
      return set(buf, mid, top + 3, 'k')
    }
  }
}

function mouth(buf: Cell[], kind: Mouth, cx: number, y: number) {
  const row = (x0: number, x1: number, yy: number, ink: Ink = 'k') => rect(buf, cx + x0, yy, x1 - x0 + 1, 1, ink)
  switch (kind) {
    case 'smile':
      row(-3, -3, y)
      row(3, 3, y)
      return row(-2, 2, y + 1)
    case 'grin':
      row(-3, 3, y)
      row(-2, 2, y + 1)
      return row(-1, 1, y + 1, 'p')
    case 'flat':
      return row(-2, 2, y + 1)
    case 'small':
      return row(-1, 1, y + 1)
    case 'open':
      row(-2, 2, y)
      row(-2, 2, y + 1)
      return row(-1, 1, y + 1, 'p')
    case 'o':
      row(-1, 1, y)
      return row(-1, 1, y + 1)
    case 'frown':
      row(-2, 2, y)
      row(-3, -3, y + 1)
      return row(3, 3, y + 1)
    case 'wobble':
      row(-3, -2, y + 1)
      row(-1, 0, y)
      row(1, 2, y + 1)
      return row(3, 3, y)
  }
}

export interface Drawn {
  back: Cell[]
  figure: Cell[]
  front: Cell[]
}

export function draw(p: Pose): Drawn {
  const back: Cell[] = new Array(W * H).fill('')
  const figure: Cell[] = new Array(W * H).fill('')
  const front: Cell[] = new Array(W * H).fill('')

  for (const s of p.back) stamp(back, s)

  const torso = 5 - p.sq
  const grow = p.sq === 2 ? 2 : p.sq === 1 ? 1 : p.sq === -1 ? -1 : 0
  const feetY = GROUND
  const top = feetY - torso - 4 // the first row of the eye bumps
  const cx = CX + p.lean

  for (const s of p.worn) stamp(figure, [s[0], s[1] + p.lean, s[2] + p.sq])

  // Feet first: the body sits on them.
  const foot = (side: -1 | 1, lift: number) => {
    const x = side < 0 ? CX - 8 : CX + 4
    if (p.feet === 'sit') {
      rect(figure, x, feetY - lift, 5, 1, 'b')
      if (lift) rect(figure, side < 0 ? x + 2 : x + 1, feetY - lift, 2, lift, 'b')
    } else {
      // Long legs trailing in the air.
      rect(figure, side < 0 ? CX - 7 : CX + 6, feetY, 2, 2, 'b')
      rect(figure, side < 0 ? CX - 8 : CX + 6, feetY + 2, 3, 1, 'b')
    }
  }
  foot(-1, p.lift[0])
  foot(1, p.lift[1])

  // Torso: full width, rounded off at the bottom.
  for (let j = 0; j < torso; j++) {
    const half = 8 + grow - (j === torso - 1 ? 1 : 0)
    const shift = Math.round((p.lean * (torso - j)) / (torso + 1))
    rect(figure, CX + shift - half, top + 4 + j, half * 2 + 1, 1, 'b')
  }
  // Head: two bumps and the brow that joins them.
  for (const bx of [cx - 7, cx + 2]) {
    rect(figure, bx + 1, top, 4, 1, 'b')
    rect(figure, bx, top + 1, 6, 2, 'b')
  }
  rect(figure, cx - 7, top + 3, 15, 1, 'b')

  // Belly, and the throat sac when it croaks.
  const belly = top + 4 + torso - 1
  if (p.puff > 0) {
    const half = 2 + p.puff
    const rows = 1 + p.puff
    for (let j = 0; j < rows; j++) {
      const inset = j === 0 || j === rows - 1 ? 1 : 0
      rect(figure, CX - half + inset, belly + 1 - rows + j + (p.puff > 2 ? 1 : 0), (half - inset) * 2 + 1, 1, 'l')
    }
  } else rect(figure, CX - 4, belly, 9, 1, 'l')

  const solid = figure.slice()
  const [le, re] = Array.isArray(p.eyes) ? p.eyes : [p.eyes, p.eyes]
  eye(figure, le, cx - 7, top, p.look, -1)
  eye(figure, re, cx + 2, top, p.look, 1)
  mouth(figure, p.mouth, cx, top + 4 + Math.max(0, Math.min(1, torso - 4)))

  for (const s of p.held) stamp(figure, s)

  // Arms over everything the frog holds.
  const shoulder = top + 6
  const [la, ra] = p.arms
  const reach = (y: number) => (p.feet === 'sit' ? Math.min(GROUND - 1, shoulder + y) : shoulder + y) // hands stop at the floor
  if (la) arm(figure, solid, CX - 8, shoulder, CX - 8 - la[0], reach(la[1]))
  if (ra) arm(figure, solid, CX + 7, shoulder, CX + 7 + ra[0], reach(ra[1]))

  for (const s of p.front) stamp(front, s)
  for (const [ink, x, y] of p.dots) set(front, CX + x, GROUND + y, ink)

  if (p.tongue) {
    let [x, y] = [cx, top + 5]
    const tx = CX + p.tongue[0]
    const ty = GROUND + p.tongue[1]
    const dx = Math.abs(tx - x)
    const dy = -Math.abs(ty - y)
    const sx = x < tx ? 1 : -1
    const sy = y < ty ? 1 : -1
    let err = dx + dy
    for (let i = 0; i < 60; i++) {
      set(front, x, y, 'p')
      if (x === tx && y === ty) break
      const e2 = 2 * err
      if (e2 >= dy) ((err += dy), (x += sx))
      if (e2 <= dx) ((err += dx), (y += sy))
    }
    rect(front, tx - 1, ty, 2, 2, 'p')
  }
  return { back, figure, front }
}

export const pose = (over: Partial<Pose> = {}): Pose => ({ ...REST, ...over })
