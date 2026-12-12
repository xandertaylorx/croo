// Serves the real renderer in a plain browser with made-up data (scripts/site/stub.js), for working on the UI
// without Electron. Rebuilds on start; open http://localhost:5199/?scene=chat|approve|models|cards|empty|live
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const PORT = Number(process.env.PORT || 5199)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.map': 'application/json' }

// ?capture also runs scripts/site/scenes.js, which opens the panels a scene needs (for screenshots).
const page = (capture) =>
  fs
    .readFileSync('dist/renderer/index.html', 'utf8')
    .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '')
    .replace('<script src="app.js"></script>', `<script src="/stub.js"></script><script src="/app.js"></script>${capture ? '<script type="module" src="/scenes.js"></script>' : ''}`)

execFileSync('node', ['scripts/build.mjs'], { stdio: 'inherit' })
http
  .createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    const url = u.pathname
    if (url === '/' || url === '/index.html') return res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }), res.end(page(u.searchParams.has('capture')))
    const file = url === '/stub.js' || url === '/scenes.js' ? `scripts/site${url}` : path.join('dist/renderer', path.normalize(url).replace(/^(\.\.[/\\])+/, ''))
    fs.readFile(file, (err, data) => (err ? (res.writeHead(404), res.end()) : (res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }), res.end(data))))
  })
  .listen(PORT, () => console.log(`UI preview on http://localhost:${PORT}/?scene=chat`))
