import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import { digest, projectPaths, safePath } from '../runtime/workspace.mjs'

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
export const fingerprint = text => text === null ? null : digest(text)

export function read(project, path) {
  const file = safePath(project, path)
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4 * 1024 * 1024) throw new Error('Unsupported file')
  const bytes = readFileSync(file)
  if (bytes.includes(0)) throw new Error('Binary file')
  return utf8.decode(bytes)
}

// Opaque calls can invalidate coverage, but a change in metadata never grants
// authorship. No project contents are collected for shell or MCP calls.
export function inventory(project) {
  const entries = []
  for (const path of projectPaths(project)) {
    let file
    try { file = safePath(project, path) } catch { continue }
    const stat = lstatSync(file, { bigint: true, throwIfNoEntry: false })
    if (stat?.isFile()) entries.push([path, String(stat.ctimeNs), String(stat.size)])
  }
  return digest(JSON.stringify(entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)))
}

function edit(source, { old_string: old, new_string: next, replace_all: all }) {
  if (typeof old !== 'string' || typeof next !== 'string') throw new Error('Invalid edit')
  if (!old && !source) return next
  if (!old || !source?.includes(old) || (!all && source.indexOf(old) !== source.lastIndexOf(old))) {
    throw new Error('Ambiguous edit')
  }
  return all ? source.replaceAll(old, () => next) : source.replace(old, () => next)
}

// Replay only exact, unambiguous apply_patch hunks. A fuzzy match made by the
// host cannot authorize sending the resulting file to a reviewer.
function update(source, body) {
  const lines = source.replaceAll('\r\n', '\n').split('\n')
  if (lines.at(-1) === '') lines.pop()
  let cursor = 0
  const output = []
  for (let i = 0; i < body.length;) {
    if (body[i].startsWith('@@')) i++
    const old = [], next = []
    while (i < body.length && !body[i].startsWith('@@') && body[i] !== '*** End of File') {
      const line = body[i++]
      if (!/^[ +-]/.test(line)) throw new Error('Invalid patch line')
      if (line[0] !== '+') old.push(line.slice(1))
      if (line[0] !== '-') next.push(line.slice(1))
    }
    const eof = body[i] === '*** End of File'
    if (eof) i++
    let at = -1
    for (let pos = eof || !old.length ? lines.length - old.length : cursor; pos <= lines.length - old.length; pos++) {
      if (pos < cursor || !old.every((line, j) => line === lines[pos + j])) continue
      if (at !== -1) throw new Error('Ambiguous hunk')
      at = pos
    }
    if (at === -1) throw new Error('Unknown hunk')
    output.push(...lines.slice(cursor, at), ...next)
    cursor = at + old.length
  }
  return output.concat(lines.slice(cursor)).join('\n') + '\n'
}

function patch(command, plan) {
  const lines = command.trim().replaceAll('\r\n', '\n').split('\n')
  if (lines.shift() !== '*** Begin Patch' || lines.pop() !== '*** End Patch') throw new Error('Invalid patch')
  const header = /^\*\*\* (Add|Delete|Update) File: (.+)$/
  for (let i = 0; i < lines.length;) {
    const [, kind, path] = lines[i++].match(header) || []
    if (!path) throw new Error('Missing path')
    const move = lines[i]?.match(/^\*\*\* Move to: (.+)$/)?.[1]
    if (move) i++
    const body = []
    while (i < lines.length && !header.test(lines[i])) body.push(lines[i++])
    plan(path, prior => {
      if (kind === 'Delete') return null
      if (kind === 'Update') return update(prior, body)
      if (body.some(line => !line.startsWith('+'))) throw new Error('Invalid addition')
      return body.map(line => line.slice(1)).join('\n') + (body.length ? '\n' : '')
    }, move)
  }
}

export function predict(project, { cwd, tool_name: tool, tool_input: input }) {
  const entries = []
  function pathOf(name) {
    return relative(project, resolve(realpathSync(cwd), name)).split(sep).join('/')
  }
  function plan(name, apply, move) {
    const from = pathOf(name)
    const path = move ? pathOf(move) : from
    const prior = read(project, from)
    if (move && read(project, path) !== null) throw new Error('Move destination exists')
    const next = apply(prior)
    if (next !== null && (typeof next !== 'string' || next.includes('\0') || Buffer.byteLength(next) > 4194304)) {
      throw new Error('Invalid text')
    }
    entries.push({ from, path, prior, next })
  }
  if (tool === 'apply_patch') {
    patch(input.command, plan)
  } else if (tool === 'Write') {
    plan(input.file_path, () => input.content)
  } else if (tool === 'Edit' || tool === 'MultiEdit') {
    plan(input.file_path, prior => (tool === 'Edit' ? [input] : input.edits).reduce(edit, prior))
  } else {
    return { inventory: inventory(project) }
  }
  return { entries }
}
