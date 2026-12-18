import { readFileSync } from 'node:fs'
import { digest } from './workspace.mjs'
import { command } from './runner.mjs'

const builtIn = name => name === 'codex' || name === 'claude'
const policyFiles = [
  'design.mjs', 'pipeline.mjs', 'performance.mjs', 'runner.mjs', 'engineering.mjs', 'quality.mjs',
  'effectiveness.mjs', 'checks.mjs', 'mutations.mjs', 'changes.mjs', 'workspace.mjs', 'validation.mjs', 'validators.mjs',
  '../../skills/simplify/SKILL.md', '../../protocols/implementation-quality.md',
  '../../protocols/test-effectiveness.md',
]

export function executionOptions(commands, env = process.env) {
  const workers = Number(env.RELAY_MUTATION_WORKERS ?? 1)
  if (!Number.isInteger(workers) || workers < 1 || workers > 4) throw Error('Expected 1 to 4 mutation workers')
  const parallel = env.RELAY_PARALLEL === undefined
    ? commands.filter(Boolean).every(builtIn) : env.RELAY_PARALLEL === 'on'
  return {
    meter:env.RELAY_MEASURE_TOKENS === 'on', parallel, workers, incremental:env.RELAY_INCREMENTAL !== 'off',
    compact:env.RELAY_COMPACT_CONTEXT !== 'off',
    standard:env.RELAY_REVIEW_MODEL, fast:env.RELAY_FAST_MODEL,
    fastRecheck:env.RELAY_FAST_RECHECK === 'on',
    policy:digest(JSON.stringify(policyFiles.map(path => digest(readFileSync(new URL(path,import.meta.url)))))),
  }
}

// Fast models are operator opt-ins. A first substantive review always uses
// the primary reviewer. Never append host-specific flags to an adapter.
export function route(name, stage, settings, evidence, simple = false) {
  const fast = settings.fast && (stage === 'antiSlop' ||
    (stage === 'effectiveness' && settings.fastRecheck && simple))
  const model = builtIn(name) ? (fast ? settings.fast : settings.standard) : undefined
  evidence.routes ??= {}
  evidence.routes[stage] = !builtIn(name) ? 'adapter' : fast ? 'fast' : model ? 'standard' : 'default'
  const argv = command(name,'reviewer',model)
  if (settings.meter && builtIn(name)) {
    argv.recordTokens = tokens => { (evidence.reviewTokens ??= {})[stage] = tokens }
  }
  return argv
}

export function timer(evidence, stage) {
  const start = performance.now()
  evidence.timings ??= {}
  return () => { evidence.timings[stage] = Math.round((performance.now()-start)*100)/100 }
}

export function timed(evidence, stage, operation) {
  const finish = timer(evidence,stage)
  try { return operation() } finally { finish() }
}

export async function measured(evidence, stage, operation) {
  const finish = timer(evidence,stage)
  try { return await operation() } finally { finish() }
}
