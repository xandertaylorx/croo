import { describe, expect, it } from 'vitest'
import { ACTS, Brain, type FrogState } from '../src/frog/brain.js'
import { CLIPS } from '../src/frog/clips.js'
import { CX, GROUND, H, W, draw, pose } from '../src/frog/rig.js'
import { frogDoing } from '../src/renderer/worklog.js'

const seeded = () => {
  let s = 7
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}
const row = (y: number, buf: string[]) => buf.slice(y * W, (y + 1) * W).join('')

describe('the frog', () => {
  it('draws every frame of every clip with a body in it and nothing held cut off at the sides', () => {
    for (const [name, clip] of Object.entries(CLIPS)) {
      expect(clip.length, name).toBeGreaterThan(0)
      for (const [ms, over] of clip) {
        expect(ms, name).toBeGreaterThan(0)
        const { figure } = draw(pose(over))
        expect(figure.filter((c) => c === 'b').length, name).toBeGreaterThan(40)
        for (let y = 0; y < H; y++) expect(figure[y * W] || figure[y * W + W - 1], `${name} touches the edge`).toBe('')
      }
    }
  })

  it('is symmetrical at rest and stands on the ground', () => {
    const { figure } = draw(pose())
    for (let y = 0; y < H; y++) for (let d = 1; d <= CX; d++) expect(figure[y * W + CX - d]).toBe(figure[y * W + CX + d] ?? '')
    expect(row(GROUND, figure)).toContain('b')
    expect(row(GROUND + 1, figure)).toBe('')
  })

  it('never stalls: every state keeps answering with a pose and a sane wait', () => {
    for (const state of Object.keys(ACTS) as FrogState[]) {
      const b = new Brain(state, 0, seeded())
      const shown = new Set<string>()
      for (let t = 0; t < 60_000; t += 25) {
        const { pose: p, wait } = b.at(t)
        expect(Number.isFinite(p.x + p.y), state).toBe(true)
        expect(wait, state).toBeGreaterThanOrEqual(0)
        expect(wait, state).toBeLessThan(5000)
        shown.add(JSON.stringify(p))
      }
      expect(shown.size, state).toBeGreaterThan(3)
    }
  })

  it('holds a pose long enough to be seen when tools fly by, but answers a question at once', () => {
    const b = new Brain('thinking', 0, seeded())
    b.at(1000)
    b.set('reading', 1000)
    expect(b.state).toBe('reading')
    b.set('thinking', 1050)
    b.at(1060)
    expect(b.state).toBe('reading')
    b.at(1750)
    expect(b.state).toBe('thinking')
    b.set('waiting', 1760)
    expect(b.state).toBe('waiting')
  })

  it('celebrates once, however often it is told the turn is done', () => {
    const b = new Brain('thinking', 0, seeded())
    b.set('happy', 1000)
    expect(b.state).toBe('happy')
    for (let t = 1000; t < 9000; t += 30) b.at(t)
    expect(b.state).toBe('idle')
    b.set('happy', 9000)
    expect(b.state).toBe('idle')
  })

  it('falls asleep when left alone and wakes when poked', () => {
    const b = new Brain('idle', 0, seeded())
    let last = b.at(0).pose
    for (let t = 0; t < 70_000; t += 30) last = b.at(t).pose
    expect(last.eyes).toBe('closed')
    b.poke(70_000)
    for (let t = 70_000; t < 72_500; t += 30) last = b.at(t).pose
    expect(last.eyes).not.toBe('closed')
  })

  it('acts out the tool that is running', () => {
    expect(frogDoing('edit_file')).toBe('typing')
    expect(frogDoing('bash')).toBe('running')
    expect(frogDoing('read_file')).toBe('reading')
    expect(frogDoing('grep')).toBe('searching')
    expect(frogDoing('web_search')).toBe('browsing')
    expect(frogDoing('mcp__github__create_issue')).toBe('working')
  })
})
