import { appendFileSync, closeSync, constants, fstatSync, openSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { digest } from '../runtime/workspace.mjs'

// Opt-in, append only to an existing private file. Never log source, prompts,
// tool arguments, paths, credentials or the reviewer's free-form response.
export function appendTrace(record) {
  const file = process.env.RELAY_HOOK_TRACE
  if (!file || !isAbsolute(file)) return
  const fd = openSync(file, constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) ||
        (process.getuid && stat.uid !== process.getuid())) throw new Error('Unsafe audit file')
    appendFileSync(fd, JSON.stringify(record) + '\n')
  } finally {
    closeSync(fd)
  }
}

export function trace(host, event, evidence, output) {
  if (!process.env.RELAY_HOOK_TRACE) return
  const { session_id, hook_event_name, tool_use_id, tool_name, agent_id, model } = event
  const decision = output.continue === false ? 'halt' : output.decision
  try {
    appendTrace({
      event: hook_event_name, host, session: digest(session_id), decision,
      call: tool_use_id && digest(JSON.stringify([agent_id, tool_name, tool_use_id])),
      edit: ['Edit', 'Write', 'MultiEdit', 'apply_patch'].includes(tool_name),
      worker: agent_id && digest(agent_id), model: typeof model === 'string' ? model : undefined,
      ...evidence,
    })
  } catch {
    // Diagnostics must never replace or weaken the original hook decision.
    process.stderr.write('Relay could not append hook evidence.\n')
  }
}
