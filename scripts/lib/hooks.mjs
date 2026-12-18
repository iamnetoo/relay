import { isDeepStrictEqual } from 'node:util'

const entry = '/.relay/core/scripts/hooks/entry.mjs'

export function registration(host) {
  const claude = host === 'claude'
  const root = claude ? '${CLAUDE_PROJECT_DIR}' : '$(git rev-parse --show-toplevel)'
  const command = 'node "' + root + entry + '" ' + host
  const hooks = {}
  function add(event, timeout, matcher) {
    hooks[event] = [{ matcher, hooks: [{ type: 'command', command, timeout }] }]
  }
  add('UserPromptSubmit', 10)
  if (claude) add('UserPromptExpansion', 10, '^relay$')
  add('SubagentStart', 10)
  add('SubagentStop', 10)
  const tools = '^(' + (claude ? 'Read|Glob|Grep|' : '') + 'apply_patch|Edit|MultiEdit|Write|NotebookEdit|Bash|PowerShell|Skill|mcp__.*)$'
  add('PreToolUse', 30, tools)
  add('PostToolUse', 30, tools)
  if (claude) add('PostToolUseFailure', 30, tools)
  add('Stop', 510)
  add('Interrupt', 3)
  add('SessionEnd', 3)
  if (claude) add('StopFailure', 3)
  return JSON.stringify({ hooks }, null, 2) + '\n'
}

export const settings = new Set(['.codex/hooks.json', '.claude/settings.json'])

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
}

// Each event gets its own group. Never add handlers to a user's matcher.
export function mergeSettings(path, current, proposed) {
  const conflict = () => { throw new Error('Check existing hook configuration in ' + path + '. No files written.') }
  let config
  try { config = JSON.parse(current) } catch { conflict() }
  if (!object(config) || ('hooks' in config && !object(config.hooks))) conflict()
  config.hooks ??= {}
  let changed = false
  for (const [name, [group]] of Object.entries(JSON.parse(proposed).hooks)) {
    const groups = config.hooks[name] === undefined ? (config.hooks[name] = []) : config.hooks[name]
    if (!Array.isArray(groups) || groups.some(g => !object(g) || !Array.isArray(g.hooks))) conflict()
    const existing = groups.filter(g => g.hooks.some(h => typeof h?.command === 'string' && h.command.includes(entry)))
    if (existing.length) {
      if (existing.length !== 1 || !isDeepStrictEqual(existing[0], group)) conflict()
    } else {
      groups.push(group)
      changed = true
    }
  }
  return changed ? JSON.stringify(config, null, 2) + '\n' : current
}
