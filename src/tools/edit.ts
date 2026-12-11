/** Exact string replacement. Throws a model-friendly error when the edit is ambiguous or impossible. */
export function applyEdit(content: string, oldStr: string, newStr: string, replaceAll = false): string {
  if (oldStr === '') throw new Error('old_string must not be empty (use write_file to create files).')
  if (oldStr === newStr) throw new Error('old_string and new_string are identical.')
  // Windows line endings in the file, plain ones from the model: match in the file's own style.
  if (content.includes('\r\n') && !oldStr.includes('\r\n')) {
    oldStr = oldStr.replace(/\n/g, '\r\n')
    newStr = newStr.replace(/\n/g, '\r\n')
  }
  const first = content.indexOf(oldStr)
  if (first === -1) {
    const loose = looseMatch(content, oldStr)
    if (loose) return content.slice(0, loose.start) + reindent(newStr, loose.indent) + content.slice(loose.end)
    throw new Error('old_string was not found in the file. It must match exactly, including whitespace. Read the file again and copy the lines as they are now.')
  }
  if (replaceAll) return content.split(oldStr).join(newStr)
  if (content.indexOf(oldStr, first + oldStr.length) !== -1) {
    throw new Error('old_string matches more than once. Add surrounding context to make it unique, or set replace_all.')
  }
  return content.slice(0, first) + newStr + content.slice(first + oldStr.length)
}

const trimEnd = (l: string) => l.replace(/\s+$/, '')

/**
 * Models often get indentation or trailing spaces slightly wrong. Find the one run of whole lines that matches
 * once those are ignored; null if there is none or more than one (then the exact-match error stands).
 */
export function looseMatch(content: string, oldStr: string): { start: number; end: number; indent: string } | null {
  const want = oldStr.replace(/\r\n/g, '\n').split('\n')
  while (want.length && !want[want.length - 1].trim()) want.pop()
  while (want.length && !want[0].trim()) want.shift()
  if (!want.length) return null
  const lines = content.split('\n')
  const norm = (l: string) => trimEnd(l).trimStart()
  const target = want.map(norm)
  const hits: number[] = []
  for (let i = 0; i + target.length <= lines.length; i++) {
    let ok = true
    for (let j = 0; j < target.length && ok; j++) ok = norm(lines[i + j]) === target[j]
    if (ok) hits.push(i)
    if (hits.length > 1) return null
  }
  if (hits.length !== 1) return null
  const i = hits[0]
  const start = lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0)
  const block = lines.slice(i, i + target.length)
  let end = start + block.join('\n').length
  if (block[block.length - 1].endsWith('\r')) end -= 1
  // How much more (or less) the file indents these lines than the model did.
  const fileIndent = /^\s*/.exec(lines[i])![0]
  const modelIndent = /^\s*/.exec(want[0])![0]
  return { start, end, indent: fileIndent.startsWith(modelIndent) ? fileIndent.slice(modelIndent.length) : '' }
}

/** Shift every line of the replacement by the indent the model left out, and drop blank lines it framed it with. */
function reindent(text: string, indent: string): string {
  const lines = text.replace(/^\s*\n/, '').replace(/\n\s*$/, '').split('\n')
  return indent ? lines.map((l) => (l.trim() ? indent + l : l)).join('\n') : lines.join('\n')
}
