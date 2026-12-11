import { describe, expect, it } from 'vitest'
import { ago, dayGroup, prettyModel } from '../src/renderer/format.js'

describe('ago', () => {
  const now = Date.parse('2026-12-11T12:00:00Z')
  it('counts minutes, hours and days', () => {
    expect(ago('2026-12-11T11:59:40Z', now)).toBe('now')
    expect(ago('2026-12-11T11:45:00Z', now)).toBe('15m')
    expect(ago('2026-12-11T09:00:00Z', now)).toBe('3h')
    expect(ago('2026-12-09T12:00:00Z', now)).toBe('2d')
  })
  it('falls back to a date, and to nothing for junk', () => {
    expect(ago('2026-10-01T12:00:00Z', now)).not.toMatch(/^\d+[mhd]$/)
    expect(ago('nope', now)).toBe('')
  })
})

describe('dayGroup', () => {
  const now = new Date(2026, 11, 11, 15)
  it('buckets by calendar day', () => {
    expect(dayGroup(new Date(2026, 11, 11, 1).toISOString(), now)).toBe('Today')
    expect(dayGroup(new Date(2026, 11, 10, 23).toISOString(), now)).toBe('Yesterday')
    expect(dayGroup(new Date(2026, 11, 6).toISOString(), now)).toBe('Previous 7 days')
    expect(dayGroup(new Date(2026, 10, 20).toISOString(), now)).toBe('Previous 30 days')
    expect(dayGroup(new Date(2025, 1, 1).toISOString(), now)).toBe('Older')
  })
})

describe('prettyModel', () => {
  it('shortens Claude and GPT ids', () => {
    expect(prettyModel('claude-sonnet-5-5')).toBe('Sonnet 5.5')
    expect(prettyModel('claude-opus-4-1-20250805')).toBe('Opus 4.1')
    expect(prettyModel('claude-haiku-5')).toBe('Haiku 5')
    expect(prettyModel('gpt-6.1-sol')).toBe('GPT-6.1 Sol')
    expect(prettyModel('gpt-5')).toBe('GPT-5')
  })
  it('leaves everything else alone', () => {
    expect(prettyModel('qwen3-coder')).toBe('qwen3-coder')
    expect(prettyModel('demo model')).toBe('demo model')
  })
})
