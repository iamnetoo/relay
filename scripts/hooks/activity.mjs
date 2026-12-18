import { digest } from '../runtime/workspace.mjs'

export function toolKind(event) {
  const { tool_name: name, tool_input: input } = event
  if (['apply_patch','Edit','Write','MultiEdit'].includes(name)) return 'edit'
  if (['Read','Glob','Grep'].includes(name)) return 'read'
  if (!['Bash','PowerShell'].includes(name)) return 'other'
  const command = typeof input?.command === 'string' ? input.command.trim() : ''
  if (/^(?:(?:node|python3?)\s+(?:--(?:test|check)|(?:\.\/)?(?:test|verify|check)[\w./-]*\b)|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|check|lint|verify)|(?:cargo|go)\s+test|pytest|vitest|jest)\b/i.test(command)) return 'verify'
  if (/^(?:cat|head|tail|ls|rg|pwd|grep|wc|git\s+(?:diff|status|log|show|ls-files)|sed\s+-n)\b/.test(command) &&
      !/[\n;&|><$`]/.test(command)) return 'read'
  return 'command'
}

// Advisory only. Equality of a metadata inventory can never prove ownership
// or authorize skipping an inspection. Retain only per-task fingerprints.
export function activity(task, event, pending, evidence) {
  if (!pending?.inventory) return
  const kind = toolKind(event)
  const key = digest(JSON.stringify([task.id, event.agent_id, event.cwd, event.tool_name,
    event.tool_input, pending.inventory]))
  pending.activity = key
  const repeated = task.completedTools?.includes(key)
  if (repeated) evidence.repeated = true
  if (!repeated || kind !== 'read' || task.hinted) return
  task.hinted = true
  return { hookSpecificOutput: { hookEventName: event.hook_event_name,
    additionalContext: 'A read repeated with no detected project change. Reuse prior evidence where reliable. Continue reading for missing context or possible drift.' } }
}

export function remember(task, pending) {
  if (!pending.activity) return
  const completed = task.completedTools ??= []
  completed.push(pending.activity)
  if (completed.length > 48) completed.shift()
}
