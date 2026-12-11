import { describe, expect, it } from 'vitest'
import { applyEdit } from '../src/tools/edit.js'
import { isTransient, resolveToolName, runTurn } from '../src/agent.js'
import { parseArgs } from '../src/providers/sse.js'
import { Permissions } from '../src/permissions.js'
import type { ChatRequest, Msg, Provider } from '../src/types.js'

describe('forgiving edits', () => {
  it('still needs an exact match when one exists', () => {
    expect(applyEdit('a\nb\n', 'b', 'c')).toBe('a\nc\n')
  })
  it('matches when the model got indentation wrong, keeping the file’s indent', () => {
    const file = 'function f() {\n    if (x) {\n        go()\n    }\n}\n'
    const out = applyEdit(file, 'if (x) {\n    go()\n}', 'if (y) {\n    stop()\n}')
    expect(out).toBe('function f() {\n    if (y) {\n        stop()\n    }\n}\n')
  })
  it('ignores trailing spaces', () => {
    expect(applyEdit('one  \ntwo\n', 'one\ntwo', 'three')).toBe('three\n')
  })
  it('keeps Windows line endings', () => {
    expect(applyEdit('a\r\nb\r\n', 'a\nb', 'x\ny')).toBe('x\r\ny\r\n')
  })
  it('refuses a loose match that is ambiguous', () => {
    expect(() => applyEdit('  x\n\tx\n', 'x ', 'y')).toThrow(/not found/)
  })
})

describe('tool names and arguments', () => {
  const offered = ['read_file', 'edit_file', 'bash', 'grep', 'list_files']
  it('maps names other agents use', () => {
    expect(resolveToolName('Read', offered)).toBe('read_file')
    expect(resolveToolName('str_replace_editor', offered)).toBe('edit_file')
    expect(resolveToolName('run_terminal_cmd', offered)).toBe('bash')
    expect(resolveToolName('functions.grep', offered)).toBe('grep')
    expect(resolveToolName('Read-File', offered)).toBe('read_file')
  })
  it('leaves unknown names alone', () => {
    expect(resolveToolName('teleport', offered)).toBe('teleport')
    expect(resolveToolName('fetch', offered)).toBe('fetch')
  })
  it('repairs sloppy JSON arguments', () => {
    expect(parseArgs('{"path": "a.ts",}')).toEqual({ path: 'a.ts' })
    expect(parseArgs('```json\n{"path": "a.ts"}\n```')).toEqual({ path: 'a.ts' })
    expect(parseArgs('{"path": "a.ts"')).toEqual({ path: 'a.ts' })
  })
  it('knows which errors are worth retrying', () => {
    expect(isTransient(new Error('API error 529: overloaded'))).toBe(true)
    expect(isTransient(new Error('fetch failed'))).toBe(true)
    expect(isTransient(new Error('API error 401: bad key'))).toBe(false)
  })
})

const hooks = { onThinking() {}, onText() {}, onTextEnd() {}, onToolRunning() {}, onToolDone() {}, confirm: async () => 'y' as const, onUsage() {}, onNote() {} }
const usage = { input: 1, output: 1 }

describe('the agent loop', () => {
  it('retries a busy provider and carries on', async () => {
    let calls = 0
    const provider: Provider = {
      async chat() {
        if (++calls === 1) throw new Error('API error 503: unavailable')
        return { text: 'done', toolCalls: [], usage }
      },
    }
    const messages: Msg[] = [{ role: 'user', content: 'hi' }]
    await runTurn({ provider, system: '', messages, cwd: process.cwd(), permissions: new Permissions('bypass'), hooks, signal: new AbortController().signal, tools: [] })
    expect(calls).toBe(2)
    expect(messages.at(-1)).toMatchObject({ role: 'assistant', content: 'done' })
  }, 10000)

  it('asks once more after an empty reply that follows a tool result', async () => {
    const seen: ChatRequest[] = []
    const replies = [
      { text: '', toolCalls: [{ id: '1', name: 'Read', args: { path: 'package.json' } }], usage },
      { text: '', toolCalls: [], usage },
      { text: 'it is croo', toolCalls: [], usage },
    ]
    const provider: Provider = { async chat(req) { seen.push(req); return replies.shift()! } }
    const messages: Msg[] = [{ role: 'user', content: 'name?' }]
    const { TOOLS } = await import('../src/tools/index.js')
    await runTurn({ provider, system: '', messages, cwd: process.cwd(), permissions: new Permissions('bypass'), hooks, signal: new AbortController().signal, tools: TOOLS.filter((t) => t.spec.name === 'read_file') })
    // "Read" ran as read_file.
    expect(messages.find((m) => m.role === 'tool')).toMatchObject({ name: 'read_file' })
    expect(messages.at(-1)).toMatchObject({ content: 'it is croo' })
    expect(seen).toHaveLength(3)
  })
})

describe('custom instructions', () => {
  it('reach the system prompt and the Claude subscription', async () => {
    const { buildSystemPrompt, buildChatPrompt } = await import('../src/prompt.js')
    const { claudeArgs } = await import('../src/subscriptions/claude.js')
    const text = 'I use pnpm, not npm.'
    expect(buildSystemPrompt(process.cwd(), new Date(), undefined, { instructions: text })).toContain(text)
    expect(buildChatPrompt(new Date(), undefined, { instructions: text })).toContain(text)
    const args = claudeArgs({ model: 'sonnet', mode: 'auto', instructions: text })
    expect(args[args.indexOf('--append-system-prompt') + 1]).toContain(text)
    expect(claudeArgs({ model: 'sonnet', mode: 'auto', instructions: text, oneShot: true }).join(' ')).not.toContain(text)
  })
})
