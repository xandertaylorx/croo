// Draws the app icons from the frog's pixel grid: '#' is the frog, anything else the background.
// Called by scripts/make-frog.mjs (npm run frog), which gets the grid from the app's own art.
// Three variants, only the colours differ: green on black (the default, build/icon.png), white on black and
// black on white. The user picks one in Settings, Appearance.
import fs from 'node:fs'
import zlib from 'node:zlib'

const SIZE = 1024
const VARIANTS = {
  'icon.png': { bg: [0, 0, 0], frog: [94, 214, 126] },
  'icon-white.png': { bg: [0, 0, 0], frog: [255, 255, 255] },
  'icon-light.png': { bg: [255, 255, 255], frog: [0, 0, 0] },
}

const margin = 0.1 // macOS icons leave breathing room around the squircle
const body = SIZE * (1 - 2 * margin)
const radius = body * 0.225
/** Signed distance to the rounded square, for smooth edges. */
function sdf(x, y) {
  const half = body / 2 - radius
  const dx = Math.max(Math.abs(x - SIZE / 2) - half, 0)
  const dy = Math.max(Math.abs(y - SIZE / 2) - half, 0)
  return Math.hypot(dx, dy) - radius
}

function draw(art, { bg, frog }) {
  // The frog fills about 62% of the tile, on whole pixels so its edges stay sharp.
  const px = Math.round((body * 0.62) / art[0].length)
  const fx = Math.round((SIZE - px * art[0].length) / 2)
  const fy = Math.round((SIZE - px * art.length) / 2)
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE)
  for (let y = 0; y < SIZE; y++) {
    raw[y * (SIZE * 4 + 1)] = 0
    for (let x = 0; x < SIZE; x++) {
      const o = y * (SIZE * 4 + 1) + 1 + x * 4
      const cover = Math.min(Math.max(0.5 - sdf(x + 0.5, y + 0.5), 0), 1)
      const gx = Math.floor((x - fx) / px)
      const gy = Math.floor((y - fy) / px)
      const cell = art[gy]?.[gx]
      const rgb = cell === '#' ? frog : bg
      raw[o] = rgb[0]
      raw[o + 1] = rgb[1]
      raw[o + 2] = rgb[2]
      raw[o + 3] = Math.round(cover * 255)
    }
  }
  return raw
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const sum = Buffer.alloc(4)
  sum.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, sum])
}
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA

export function drawIcons(art) {
  fs.mkdirSync('build', { recursive: true })
  for (const [name, colours] of Object.entries(VARIANTS)) {
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(draw(art, colours), { level: 9 })), chunk('IEND', Buffer.alloc(0))])
    fs.writeFileSync(`build/${name}`, png)
    console.log(`wrote build/${name}`)
  }
}
