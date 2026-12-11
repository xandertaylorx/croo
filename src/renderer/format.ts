/** Small text helpers for the interface. No DOM, so they can be tested on their own. */

/** "now", "4m", "3h", "2d", then a short date. */
export function ago(iso: string, now = Date.now()): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const s = Math.max(0, (now - t) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** Which day bucket a chat falls in, for the Chat mode list. */
export function dayGroup(iso: string, now = new Date()): string {
  const d = new Date(iso).getTime()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (d >= start) return 'Today'
  if (d >= start - 86400000) return 'Yesterday'
  if (d >= start - 86400000 * 7) return 'Previous 7 days'
  if (d >= start - 86400000 * 30) return 'Previous 30 days'
  return 'Older'
}

/** "claude-sonnet-5-5" reads as "Sonnet 5.5", "gpt-6.1-sol" as "GPT-6.1 Sol". Anything else is shown as it is. */
export function prettyModel(id: string): string {
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id)
  if (claude) return `${claude[1][0].toUpperCase()}${claude[1].slice(1)} ${claude[2]}${claude[3] ? `.${claude[3]}` : ''}`
  const gpt = /^gpt-([\d.]+)(?:-([a-z]+))?$/.exec(id)
  if (gpt) return `GPT-${gpt[1]}${gpt[2] ? ` ${gpt[2][0].toUpperCase()}${gpt[2].slice(1)}` : ''}`
  return id
}
