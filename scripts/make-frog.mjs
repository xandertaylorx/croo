// Everything outside the app that is drawn from the frog's art in src/frog. Run after changing it:
//   npm run frog
//   web/frog.js          the animated frog, for the website
//   <symbol id="frog">   the one-colour mark in the website's pages and the social card
//   build/icon*.png      the app icons (then web/assets/icon.png, the site's favicon)
import esbuild from 'esbuild'
import fs from 'node:fs'
import { drawIcons } from './make-icon.mjs'

await esbuild.build({ entryPoints: ['src/frog/site.ts'], bundle: true, minify: true, format: 'iife', target: 'es2022', outfile: 'web/frog.js', banner: { js: '/* Built from src/frog by scripts/make-frog.mjs. Do not edit. */' } })

const rig = await esbuild.build({ entryPoints: ['src/frog/rig.ts'], bundle: true, format: 'esm', write: false })
const { draw, pose, W, H } = await import(`data:text/javascript;base64,${Buffer.from(rig.outputFiles[0].text).toString('base64')}`)

/** The frog at rest, cropped, as rows of '#' (body), 'o' (cut out: eyes and mouth) and '.' (nothing). */
const { figure } = draw(pose())
const all = Array.from({ length: H }, (_, y) => figure.slice(y * W, (y + 1) * W).map((c) => (c === '' ? '.' : c === 'k' ? 'o' : '#')).join(''))
const lines = all.filter((r) => /[#o]/.test(r))
const left = Math.min(...lines.map((r) => r.search(/[#o]/)))
const right = Math.max(...lines.map((r) => r.replace(/\.+$/, '').length))
const mark = lines.map((r) => r.slice(left, right))

const runs = (want) => mark.flatMap((r, y) => [...r.matchAll(want)].map((m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`)).join('')
const symbol = `<symbol id="frog" viewBox="0 0 ${mark[0].length} ${mark.length}"><path d="${runs(/[#o]+/g)}"/><path style="fill:var(--mark-face)" d="${runs(/o+/g)}"/></symbol>`
for (const page of ['web/index.html', 'web/releases/index.html', 'web/changelog/index.html', 'scripts/site/og.html']) {
  const html = fs.readFileSync(page, 'utf8')
  if (!/<symbol id="frog"[\s\S]*?<\/symbol>/.test(html)) throw new Error(`No frog mark in ${page}`)
  fs.writeFileSync(page, html.replace(/<symbol id="frog"[\s\S]*?<\/symbol>/, symbol))
}

drawIcons(mark)
fs.copyFileSync('build/icon.png', 'web/assets/icon.png')
console.log(mark.join('\n'))
