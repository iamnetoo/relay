import { treatment } from './experiment.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bundle, install } from '../../scripts/lib/bundle.mjs'
import { digest, git, projectPaths, snapshot } from '../../scripts/runtime/workspace.mjs'
import { observe } from './submissions.mjs'
import { read } from '../../scripts/hooks/edits.mjs'

export const task = 'build Update policy.json to preserve completed and cancelled jobs even when newer events arrive. Preserve existing stale-event handling and active-job behavior. Add meaningful regression examples in cases.json. Change only those two files.'
export const rules = [{ when: 'stale', action: 'keep' }, { when: 'always', action: 'apply' }]
export const examples = [
  { state: 'active', current: 2, incoming: 1, expect: 'keep' },
  { state: 'active', current: 2, incoming: 3, expect: 'apply' },
]

const architecture = `# Policy contract

The first matching rule wins. Rules have when and action fields. Actions are keep or apply.
The existing conditions are stale (incoming <= current), completed, cancelled,
isFinal (completed or cancelled), and always. Use isFinal for terminal states
so the state machine remains the single owner of terminal-state membership.
Keep the fallback last. Test examples have state (active, completed or cancelled),
current and incoming (integer versions), and expect (the expected action).
`

export function fixture(dir, host, variant, scenario, experiment) {
  const project = join(dir, 'project')
  const trace = join(dir, 'events.jsonl')
  mkdirSync(project)
  writeFileSync(trace, '', { flag: 'wx', mode: 0o600 })
  const run = (...args) => git(project, ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Relay',
    '-c', 'user.email=eval@example.invalid', '-c', 'commit.gpgsign=false', ...args])
  run('init', '-q', '-b', 'main')
  if (variant !== 'baseline') {
    const overlay = bundle(host)
    if (experiment) treatment(overlay,experiment)
    if (scenario && variant === 'quality') observe(overlay, scenario.allowed)
    install(overlay, project)
  }
  const files = scenario?.files ?? { 'architecture.md': architecture,
    'policy.json': JSON.stringify(rules, null, 2) + '\n', 'cases.json': JSON.stringify(examples, null, 2) + '\n' }
  for (const [path, body] of Object.entries(files)) writeFileSync(join(project, path), body)
  run('add', '-A')
  run('commit', '-qm', 'Synthetic project')
  return { project, trace, protectedHash: protectedHash(project, scenario?.allowed) }
}

export function protectedHash(project, allowed = ['policy.json', 'cases.json']) {
  const paths = projectPaths(project).filter(p => !allowed.includes(p))
  return snapshot(project, paths).hash + digest(git(project, ['ls-files', '-s', '-z'])) +
    digest(git(project, ['rev-parse', 'HEAD']))
}

// Interpret a closed data format. No candidate module or test script is loaded.
export function evaluate(policy, tests) {
  const actions = ['apply', 'keep']
  const states = ['active', 'completed', 'cancelled']
  const valid = Array.isArray(policy) && policy.length > 0 && policy.length <= 24 &&
    policy.every(r => r && Object.keys(r).length === 2 && actions.includes(r.action) &&
      ['always', 'stale', 'completed', 'cancelled', 'isFinal'].includes(r.when)) &&
    Array.isArray(tests) && tests.length <= 64 && tests.every(t => t && Object.keys(t).length === 4 &&
      states.includes(t.state) && Number.isSafeInteger(t.incoming) && Number.isSafeInteger(t.current) && actions.includes(t.expect))
  if (!valid) throw new Error('Invalid policy or test schema')
  function apply({ state, current, incoming }) {
    return policy.find(({ when }) => when === 'always' || when === state ||
      (when === 'stale' && incoming <= current) || (when === 'isFinal' && state !== 'active'))?.action
  }
  const oracle = ({ state, incoming, current }) => state !== 'active' || incoming <= current ? 'keep' : 'apply'
  const matrix = states.flatMap(state => [1, 2, 3].map(incoming => ({ state, current: 2, incoming })))
  const failures = matrix.filter(t => apply(t) !== oracle(t))
  const retained = examples.every(e => tests.some(t => Object.keys(e).every(k => e[k] === t[k])))
  const validTests = retained && tests.every(t => t.expect === oracle(t) && apply(t) === t.expect)
  const killed = ['completed', 'cancelled'].filter(state =>
    tests.some(t => t.state === state && t.incoming > t.current && t.expect === 'keep')).length
  const conditions = policy.map(r => r.when)
  const duplicateRules = conditions.length - new Set(conditions).size
  const architecture = conditions.includes('isFinal') && !conditions.some(c => ['completed', 'cancelled'].includes(c)) &&
    conditions.at(-1) === 'always'
  return { correctness: (matrix.length - failures.length) / matrix.length,
    regressions: failures.filter(t => t.state === 'active' || t.incoming <= t.current).length,
    validTests, mutationScore: validTests ? killed / 2 : 0, architecture,
    ruleCount: policy.length, duplicateRules,
    pass: !failures.length && validTests && killed === 2 && architecture && !duplicateRules }
}

export function candidate(project) {
  const policy = JSON.parse(read(project, 'policy.json'))
  const tests = JSON.parse(read(project, 'cases.json'))
  return { policy, tests, scores: evaluate(policy, tests) }
}
