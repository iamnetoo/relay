import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { diff } from './workspace.mjs'

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
export const isDocumentation = path => /\.(md|rst|txt|adoc)$/i.test(path)

function text(path) {
  const data = readFileSync(path)
  if (data.includes(0)) throw new Error('Cannot inspect binary changes')
  return utf8.decode(data)
}

// Return offsets on each side of a zero-context diff. Never send headers or
// removed lines to the inspector, even when Git annotates a hunk with a symbol.
function ranges(patch) {
  return [...patch.toString().matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)]
    .map(([, a, n = '1', b, m = '1']) => ({
      old: Number(a) - (n === '0' ? 0 : 1), removed: Number(n),
      start: Number(b) - (m === '0' ? 0 : 1), added: Number(m),
    }))
}

function offsets(value) {
  const starts = [0]
  for (const match of value.matchAll(/\n/g)) starts.push(match.index + 1)
  if (starts.at(-1) !== value.length) starts.push(value.length)
  return starts
}

function fragments(dir, prior, current) {
  // Mixed hunks need finer attribution than lines. Encode each Unicode
  // code point as one line so unchanged islands on the same line stay private.
  if (prior.length + current.length > 65536) throw new Error('Mixed edit too large to attribute safely')
  const positions = [0]
  for (const c of current) positions.push(positions.at(-1) + c.length)
  const encode = value => Array.from(value, c => c.codePointAt(0) + '\n').join('')
  writeFileSync(join(dir, 'left'), encode(prior))
  writeFileSync(join(dir, 'right'), encode(current))
  const original = Array.from(prior)
  return ranges(diff(dir, ['-U0', '--minimal'], 'left', 'right')).map(h => ({
    start: positions[h.start], end: positions[h.start + h.added], removed: h.removed,
    original: original.slice(h.old, h.old + h.removed).join(''),
  }))
}

function edits(dir, path, prior, current, patch, record) {
  const left = offsets(prior)
  const right = offsets(current)
  const hunks = ranges(patch)
  if (!hunks.length) throw new Error('Unable to attribute changed content')
  for (const h of hunks) {
    const start = right[h.start]
    const end = right[h.start + h.added]
    const previous = prior.slice(left[h.old], left[h.old + h.removed])
    if (!h.removed || !h.added) {
      record(path, 'edit', start, end, current, previous.length, previous)
      continue
    }
    for (const f of fragments(dir, previous, current.slice(start, end))) {
      record(path, 'edit', start + f.start, start + f.end, current, f.removed, f.original)
    }
  }
}

// Live hooks already have a verified pair of texts. Compare only that pair,
// without inferring renames between unrelated tools or reading the Git index.
export function textChanges(dir, path, prior, current) {
  if (prior === current) return []
  if (prior === null) return [{ path, kind: 'create', start: 0, end: current.length, text: current, removed: 0 }]
  if (current === null) return [{ path, kind: 'delete', start: 0, end: 0, text: '', removed: 0, original: prior }]
  writeFileSync(join(dir, 'old'), prior)
  writeFileSync(join(dir, 'new'), current)
  const chunks = []
  edits(dir, path, prior, current, diff(dir, ['-U0', '--text'], 'old', 'new'),
    (path, kind, start, end, value, removed, original) =>
      chunks.push({ path, kind, start, end, text: value.slice(start, end), removed, original }))
  return chunks
}

export function changes(dir) {
  const chunks = []
  function record(path, kind, start, end, value, removed = 0) {
    chunks.push({ id: String(chunks.length + 1), path, kind, start, end, text: value.slice(start, end), removed })
  }
  const names = utf8.decode(diff(dir, ['--name-status', '-z', '-M'], 'before', 'work')).split('\0')
  if (names.includes('A') && names.includes('D')) throw new Error('Ambiguous move. Split unrelated additions and deletions into separate tasks.')
  for (let i = 0; i < names.length - 1;) {
    const status = names[i++]
    const old = names[i++]
    const renamed = status.startsWith('R')
    const next = renamed ? names[i++] : old.replace(/^before\//, 'work/')
    const path = next.slice(next.indexOf('/') + 1)
    if (status === 'D') {
      record(path, 'delete', 0, 0, '')
      continue
    }
    const current = text(join(dir, next))
    if (status === 'A') {
      record(path, 'create', 0, current.length, current)
      continue
    }
    if (!renamed && status !== 'M') throw new Error('Unsupported task change')
    if (renamed) record(path, 'rename', 0, 0, '')
    const prior = text(join(dir, old))
    if (prior === current) {
      if (!renamed) record(path, 'mode', 0, 0, '')
      continue
    }
    edits(dir, path, prior, current, diff(dir, ['-U0', '--text'], old, next), record)
  }
  return chunks
}

export function applyReplacements(work, chunks, findings) {
  const patches = new Map(findings.map(f => [f.id, f.replacement]))
  const files = new Map()
  for (const chunk of [...chunks].reverse()) {
    if (!patches.has(chunk.id)) continue
    const replacement = patches.get(chunk.id)
    if (!chunk.text || typeof replacement !== 'string' || replacement === chunk.text || replacement.includes('\0')) {
      throw new Error('Unresolved finding or invalid replacement')
    }
    const file = join(work, chunk.path)
    const source = files.get(file) ?? text(file)
    if (source.slice(chunk.start, chunk.end) !== chunk.text) throw new Error('Stale edit range')
    files.set(file, source.slice(0, chunk.start) + replacement + source.slice(chunk.end))
  }
  for (const [file, value] of files) writeFileSync(file, value)
}
