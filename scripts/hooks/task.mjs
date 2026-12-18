import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDocumentation, textChanges } from '../runtime/changes.mjs'
import { digest } from '../runtime/workspace.mjs'
import { activity, remember } from './activity.mjs'
import { fingerprint, inventory, predict, read } from './edits.mjs'

// Keep a reversible delta instead of copying the working tree into session
// state. Only the inspector's allowlisted fields ever leave this process.
function baseline(current, edits) {
  if (edits[0]?.kind === 'create') return null
  if (edits[0]?.kind === 'delete') return edits[0].original
  for (const { start, end, original } of edits.toReversed()) {
    current = current.slice(0, start) + original + current.slice(end)
  }
  return current
}

function prepare(project, task, event) {
  const plan = predict(project, event)
  if (plan.inventory) return plan
  const dir = mkdtempSync(join(tmpdir(), 'relay-diff-'))
  try {
    const entries = plan.entries.map(({ from, path, prior, next }) => {
      const previous = task.files.find(f => f.path === from)
      const before = fingerprint(prior)
      const intact = previous?.hash === before
      const base = intact ? baseline(prior, previous.edits) : prior
      const origin = intact ? previous.origin : from
      const variants = [next]
      if (prior?.includes('\r\n') && next?.includes('\n') && !next.includes('\r')) {
        variants.push(next.replaceAll('\n', '\r\n'))
      }
      const expected = variants.map(text => ({
        hash: fingerprint(text), edits: textChanges(dir, path, base, text),
      }))
      return { from, path, origin, before, expected, drift: !!previous && !intact }
    })
    return { entries }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function record(project, task, { from, path, origin, before, expected, drift }) {
  const hash = fingerprint(read(project, path))
  if (from === path && hash === before) return
  const moved = from !== path
  const source = moved ? fingerprint(read(project, from)) : null
  if (moved && hash === null && source === before) return
  const match = expected.find(v => v.hash === hash)
  if (!match || source !== null) {
    task.gap = 'Tool result differs from the requested edit.'
    return
  }
  if (drift) task.gap = 'Concurrent changes interrupted the edit history.'
  delete task.approved
  task.files = task.files.filter(f => f.path !== path && f.path !== from)
  if (match.edits.length || origin !== path) task.files.push({ path, origin, ...match })
}

export function track(project, task, event, evidence) {
  const { hook_event_name: name, tool_use_id: id, tool_name: tool, agent_id: agent } = event
  if (!id) {
    task.gap = 'Missing tool id.'
    return
  }
  const key = digest(JSON.stringify([event.turn_id, agent, tool, id]))
  const pending = task.pending[key]
  if (name === 'PreToolUse') {
    if (pending) task.gap = 'Duplicate tool id.'
    try {
      task.pending[key] = prepare(project, task, event)
      const plan = task.pending[key]
      return { entries: plan.entries, hint: activity(task, event, plan, evidence) }
    } catch {
      task.pending[key] = { unknown: true }
    }
    return
  }
  delete task.pending[key]
  if (!pending || pending.unknown) {
    if (name !== 'PostToolUseFailure') task.gap = 'Missing or unsupported edit record.'
    return
  }
  try {
    if (pending.inventory) {
      if (pending.inventory !== inventory(project)) task.gap = 'Unattributed changes during a shell or external tool call.'
      else if (name === 'PostToolUse') remember(task, pending)
    } else {
      for (const entry of pending.entries) record(project, task, entry)
    }
  } catch {
    task.gap = 'Cannot verify the result of a tool call.'
  }
}

export function fresh(project, files) {
  return files.every(({ path, hash }) => fingerprint(read(project, path)) === hash)
}

export function scope(project, task) {
  const chunks = []
  let gap = task.gap
  if (task.agents.length) return { chunks, gap: 'Wait for delegated work to finish before completing the task.' }
  if (Object.keys(task.pending).length) gap = 'Missing post-tool event.'
  for (const { path, origin, hash, edits } of task.files) {
    if (isDocumentation(path) && isDocumentation(origin)) continue
    let current
    try { current = read(project, path) } catch {
      gap = 'Cannot safely read a changed file.'
      continue
    }
    const changed = fingerprint(current) !== hash
    if (changed) gap = 'Concurrent edits excluded from inspection.'
    const candidates = [...edits]
    if (origin !== path) candidates.unshift({ path, kind: 'rename', start: 0, text: '', removed: 0 })
    for (const { kind, start, text, removed } of candidates) {
      // On drift, only reuse an already verified, unique insertion at its
      // original offset. Never derive reviewer text from the concurrent file.
      if (changed && (!text || !current || current.indexOf(text) !== start || current.lastIndexOf(text) !== start)) continue
      const line = current?.slice(0, start).split('\n').length ?? 1
      chunks.push({ id: String(chunks.length + 1), path, line, start, kind, text, removed })
    }
  }
  return { chunks, gap }
}
