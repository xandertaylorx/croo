# Contributing

Thanks for helping! Croo aims to stay small and readable, so please keep changes focused.

```bash
git clone https://github.com/xandertaylorx/croo && cd croo
npm install
npm run dev       # build and launch the app
npm test          # vitest
npm run typecheck
```

Guidelines:

- Prefer Node built-ins and native `fetch` over new dependencies. The only runtime dependency is `node-pty` (for the terminal panel); Electron, xterm and the build tools are dev-only.
- Add or update tests for behaviour changes (`test/`).
- The interface's tokens, layout and shell live in `src/renderer/ui.css`; content styles (markdown, cards, settings, panels) in `src/renderer/styles.css`; the frog lives in `src/frog` (`rig.ts` draws a pose, `clips.ts` is every animation, `brain.ts` decides what plays). After changing it, run `npm run frog` to rebuild the icons and the website's copy.
- `npm run ui` serves the real interface in a browser with made-up data (`scripts/site/stub.js`), so you can work on the UI without Electron. `?scene=live` plays a made-up turn on repeat.
- Never commit API keys, tokens or personal config.
- Open an issue before large changes.

By contributing you agree your work is released under the MIT license.
