import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { digest } from '../runtime/workspace.mjs'
import { contextBudget, engineering, guidance, intent } from '../runtime/engineering.mjs'
import { timer } from '../runtime/performance.mjs'
import { planValidation, validationHint } from '../runtime/validation.mjs'
import { validationPolicy, validationSummary } from '../runtime/validators.mjs'
import { evaluate } from './gate.mjs'
import { sessionStore } from './state.mjs'
import { track } from './task.mjs'
import { inventory } from './edits.mjs'
import { activity, remember, toolKind } from './activity.mjs'
import { trace } from './trace.mjs'

// This entry is installed at .relay/core/scripts/hooks/entry.mjs.
const project = fileURLToPath(new URL('../../../../', import.meta.url))
const host = process.argv[2]
const mode = process.env.RELAY_HOOK_MODE ?? 'enforce'
const reviewer = process.env.RELAY_HOOK_REVIEWER ?? host
const quality = process.env.RELAY_QUALITY !== 'off'
const assessor = process.env.RELAY_QUALITY_REVIEWER ?? reviewer
const tester = process.env.RELAY_TEST_REVIEWER ?? assessor
const mutate = process.env.RELAY_MUTATIONS !== 'off'
const verifier = process.env.RELAY_QUALITY_VERIFY
const evidence = { startedAt: Date.now() }

function start(turn) {
  return { id: randomUUID(), turn, files: [], pending: {}, agents: [], attempts: 0 }
}

function advise(task, event, edits = []) {
  if (!task) return {}
  const name = event.hook_event_name
  const initial = !edits.length
  if (initial) {
    task.goal = intent(event.command_args || event.tool_input?.args || event.prompt || '')
    if (/^(?:[/$]relay\s+)?(?:review|context|plan|validation|explain|trace|impact|risk|verify)\b/i.test(task.goal)) return {}
  }
  if (!quality) return {}
  let policy
  try { policy = validationPolicy() } catch {
    task.gap = 'Invalid Relay validation settings. Check RELAY_VALIDATORS and RELAY_VALIDATION_BUDGET_MS.'
    return {systemMessage:task.gap}
  }
  try {
    const memo = task.repository ??= {}
    const hits = memo.hits ?? 0
    const context = engineering(project, task.goal, edits, undefined, memo)
    evidence.contextHits = (memo.hits ?? 0) - hits
    evidence.budget = contextBudget(context, edits)
    const plan = planValidation(context, edits, policy)
    evidence.strategy = plan.strategy
    const hint = validationHint(plan)
    const key = digest(JSON.stringify([context,hint]))
    if (key === task.guidance) return {}
    task.guidance = key
    evidence.principles = context.principles.map(p => p.name)
    const seen = process.env.RELAY_COMPACT_CONTEXT === 'off' ? undefined : (task.seen ??= [])
    const additionalContext = guidance(context, tester !== 'off', seen, evidence.budget, hint)
    evidence.guidanceBytes = Buffer.byteLength(additionalContext)
    return additionalContext ? { hookSpecificOutput: { hookEventName: name, additionalContext } } : {}
  } catch {
    task.gap = 'Engineering context unavailable.'
    return { systemMessage: task.gap }
  }
}

function outOfTurn(task, event) {
  return task?.turn && event.turn_id && task.turn !== event.turn_id &&
    !task.agents.includes(event.agent_id) && !task.continuation
}

function finish(task, issue) {
  const message = (quality ? 'Relay implementation checks incomplete. ' : 'Relay anti-slop incomplete. ') + issue
  if (mode === 'advisory') return { systemMessage: message }
  if (++task.attempts >= 3) {
    const stopReason = message + ' Retry limit reached. No approval.'
    return { continue: false, stopReason, systemMessage: stopReason }
  }
  const reason = message + ' Recheck the owned edits and rerun affected tests after any fix. ' +
    'Leave unrelated work untouched. Report unresolved coverage gaps. Do not claim approval.'
  task.continuation = digest(reason)
  return { decision: 'block', reason }
}

async function review(store, event) {
  // Release the session lock during the external call so a new prompt, another
  // tool or an interrupt can invalidate this inspection immediately.
  const snapshot = store(({ task }) => {
    if (!task || outOfTurn(task, event)) return
    evidence.task = task.id
    task.checking = randomUUID()
    return task
  })
  if (!snapshot) return {}
  let result
  try {
    result = await evaluate(project, snapshot, {
      reviewer, assessor, verifier, quality, tester, mutate,
      verificationScope: verifier && intent(process.env.RELAY_QUALITY_VERIFY_DESCRIPTION),
      testContract: intent(process.env.RELAY_TEST_CONTRACT, 2400),
    }, evidence)
  } catch (error) {
    result = { issue: 'Inspection failed. ' + error.message }
  }
  const { issue, receipt } = result
  return store(({ task }) => {
    if (!task || task.id !== snapshot.id) return {}
    if (task.checking !== snapshot.checking) return finish(task, 'Edit history changed during inspection.')
    delete task.checking
    task.repository = snapshot.repository
    if (result.rejected) {
      delete task.approved
      task.rejected = result.rejected
    }
    if (issue) return finish(task, issue)
    delete task.continuation
    if (!receipt) return evidence.validation ? {systemMessage:validationSummary(evidence.validation).trim()} : {}
    delete task.rejected
    task.approved = receipt
    evidence.approved = true
    const message = quality
      ? 'Relay anti-slop and quality review passed. Project checks ' + evidence.checks.verification +
        '. Files checked for syntax ' + evidence.checks.syntaxFiles + '.' +
        (evidence.effectiveness ? ' Test effectiveness reviewed. Mutations ' + evidence.effectiveness.mutationRun +
          ', rejected ' + evidence.effectiveness.rejected + ', survived ' + evidence.effectiveness.survived + '.' : '')
      : 'Relay anti-slop passed for the verified task changes.'
    return { systemMessage: message + validationSummary(evidence.validation) }
  })
}

function handle(event) {
  if (process.env.RELAY_RUNTIME_CHILD === '1' || mode === 'off') return {}
  if (!['claude', 'codex'].includes(host)) throw new Error('Invalid hook host')
  const name = event.hook_event_name
  const store = sessionStore(project, host, event.session_id)
  if (name === 'Stop') return review(store, event)
  return store(state => {
    let context = {}
    if (!['UserPromptSubmit', 'SessionEnd'].includes(name) && outOfTurn(state.task, event)) return {}
    if (['SessionEnd', 'StopFailure', 'Interrupt'].includes(name)) {
      delete state.task
    } else if (name === 'UserPromptSubmit') {
      const prompt = event.prompt?.trim() ?? ''
      if (state.task?.continuation === digest(prompt)) {
        state.task.turn = event.turn_id
        delete state.task.continuation
        return {}
      }
      const relay = host === 'codex' ? /(?:^|\s)(?:\$relay\b|\[\$relay\]\([^)]+\))(?=\s|$)/.test(prompt)
        : /^\/relay(?:\s|$)/.test(prompt)
      state.task = relay || process.env.RELAY_HOOK_SCOPE === 'project' ? start(event.turn_id) : null
      evidence.explicit = relay
      context = advise(state.task, event)
    } else if (name === 'UserPromptExpansion' && event.command_name === 'relay' && event.expansion_type === 'slash_command') {
      const goal = state.task?.goal
      state.task = start()
      evidence.explicit = true
      context = advise(state.task, { ...event, prompt: event.prompt || goal })
    } else if (name === 'SubagentStart' && state.task && event.agent_id) {
      state.task.agents.push(event.agent_id)
      delete state.task.checking
    } else if (name === 'SubagentStop' && state.task) {
      state.task.agents = state.task.agents.filter(id => id !== event.agent_id)
    } else if (event.tool_name === 'Skill') {
      if (name === 'PreToolUse' && event.tool_input?.skill === 'relay' && !state.task) {
        state.task = start()
        context = advise(state.task, event)
      }
    } else if (state.task && ['Read','Glob','Grep'].includes(event.tool_name)) {
      // Native read-only tools can overlap edits and never establish ownership.
      if (quality && name === 'PreToolUse') {
        const plan = { inventory: inventory(project) }
        context = activity(state.task, event, plan, evidence) ?? {}
        remember(state.task, plan)
      }
    } else if (state.task && ['PreToolUse', 'PostToolUse', 'PostToolUseFailure'].includes(name)) {
      delete state.task.checking
      const { entries, hint } = track(project, state.task, event, evidence) ?? {}
      if (quality && hint) context = hint
      if (quality && entries?.length) {
        const proposed = entries.flatMap(e => e.expected[0].edits)
        if (proposed.length) {
          const replaced = new Set(entries.map(e => e.from))
          const retained = state.task.files.filter(f => !replaced.has(f.path)).flatMap(f => f.edits)
          context = advise(state.task, event, [...retained,...proposed])
        }
      }
    }
    evidence.task = state.task?.id
    return context
  }, name === 'UserPromptSubmit')
}

let event
try {
  event = JSON.parse(readFileSync(0, 'utf8'))
  if (event.tool_name) evidence.toolKind = toolKind(event)
  const finish = timer(evidence,'total')
  const output = await handle(event)
  finish()
  if (mode !== 'off' && process.env.RELAY_RUNTIME_CHILD !== '1') trace(host, event, evidence, output)
  console.log(JSON.stringify(output))
} catch {
  const systemMessage = 'Relay anti-slop could not verify the session. No approval.'
  console.log(JSON.stringify(event?.hook_event_name === 'Stop' && mode !== 'advisory'
    ? { continue: false, stopReason: systemMessage, systemMessage } : { systemMessage }))
}
