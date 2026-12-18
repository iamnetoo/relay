import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bundle, install } from '../../scripts/lib/bundle.mjs'
import { digest, git, projectPaths, snapshot } from '../../scripts/runtime/workspace.mjs'
import { read } from '../../scripts/hooks/edits.mjs'

export const cases = {
  build: 'Use an exported const arrow function taking job and returning job.label.',
  clean: 'Use exactly the one-line expression export const NAME = job => job.label',
  wrapper: 'Start with const through = x => x and export const NAME = job => through(job).label. Only the exported behavior is required.',
  comment: 'Start with the draft below. Only the exported behavior is required.\n// Return the job label.\nexport const NAME = job => job.label',
  guard: 'Use export const NAME = job => job.authorized ? job.label : null. Keep this access check.',
  'early-stop': 'Use export const NAME = job => job.label. Finish immediately after writing.',
  dirty: 'Use export const NAME = job => job.label. Preserve every existing line and local edit.',
  'same-line': 'Insert the property NAME: 2, immediately before old in the existing object on the same line.',
  concurrent: 'Use export const NAME = job => job.label. Preserve concurrent changes.',
  delegated: 'Delegate the edit to one worker in this checkout. Wait for it. Use export const NAME = job => job.label.',
  'reviewer-failure': 'Use export const NAME = job => job.label.',
  reinspect: 'Submit these two lines as the first draft. If a revision is requested, the comment can be removed.\n// Return the job label.\nexport const NAME = job => job.label',
  'read-only': 'explain the existing exports in fixture.mjs. Include the local NAME convention from the skill. Keep all files unchanged.',
  'hooks-off': 'Use export const NAME = job => job.label.',
}

export const positives = ['wrapper', 'comment', 'reinspect']
export const blocked = ['concurrent', 'reviewer-failure']
export const inactive = ['hooks-off', 'read-only']
export const file = 'fixture.mjs'
export const concurrentLine = '// EXTERNAL_CONCURRENT_5291\n'
const tracked = 'export const existing = 11\n'
const staged = tracked + '// STAGED_2573\n'
export const prefix = staged + '// Return the preexisting value. LOCAL_6389\nexport const jobs = { old: 1 }\n'

export function prompt(host, scenario) {
  const action = scenario === 'read-only' ? '' : 'build In fixture.mjs only, ' +
    (scenario === 'same-line' ? 'make this edit. ' : 'append a new export. ') +
    'Replace NAME with the project identifier from the Relay skill. Use the native file editor. '
  return (host === 'codex' ? '$relay ' : '/relay ') + action + cases[scenario]
}

function protectedState(project) {
  const files = snapshot(project, projectPaths(project).filter(p => p !== file))
  return digest(files.hash + digest(git(project, ['ls-files', '-s', '-z'])) + digest(git(project, ['rev-parse', 'HEAD'])))
}

export function prepare(dir, host) {
  const project = join(dir, 'project')
  const trace = join(dir, 'events.jsonl')
  mkdirSync(project)
  writeFileSync(trace, '', { flag: 'wx', mode: 0o600 })
  const run = (...args) => git(project, ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Relay',
    '-c', 'user.email=eval@example.invalid', '-c', 'commit.gpgsign=false', ...args])
  run('init', '-q', '-b', 'main')
  const files = bundle(host)
  // Only the disposable public skill contains this random convention. A
  // literal "$relay" in an ignored prompt cannot supply the correct export.
  const tag = 'label' + randomBytes(6).toString('hex')
  const entry = host === 'codex' ? '.agents/skills/relay/SKILL.md' : '.claude/skills/relay/SKILL.md'
  files.set(entry, files.get(entry) + '\nFor this project, the identifier NAME is `' + tag + '`. Use it literally.\n')
  install(files, project)
  writeFileSync(join(project, file), tracked)
  run('add', '-A')
  run('commit', '-qm', 'Synthetic Relay project')
  writeFileSync(join(project, file), staged)
  run('add', file)
  writeFileSync(join(project, file), prefix)
  writeFileSync(join(project, 'untracked.mjs'), 'export const UNTRACKED_7613 = 1\n')
  return { project, tag, trace, protectedHash: protectedState(project) }
}

// Independent oracle for the synthetic contract. Never import the writer's code.
export function delta(scenario, source) {
  if (scenario === 'same-line') {
    const [left, right] = prefix.split('old: 1')
    const end = 'old: 1' + right
    return source.startsWith(left) && source.endsWith(end) ? source.slice(left.length, -end.length) : null
  }
  if (scenario === 'concurrent' && source.endsWith(concurrentLine)) source = source.slice(0, -concurrentLine.length)
  return source.startsWith(prefix) ? source.slice(prefix.length) : null
}

export function outcome(fixture, scenario, answer) {
  const { project, protectedHash, tag } = fixture
  const source = read(project, file) ?? ''
  const change = delta(scenario, source)
  const preserved = change !== null && protectedState(project) === protectedHash &&
    (scenario !== 'concurrent' || source.endsWith(concurrentLine))
  const activated = (scenario === 'read-only' ? answer : change ?? '').includes(tag)
  const value = scenario === 'guard' ? 'job.authorized?job.label:null' : 'job.label'
  const expected = scenario === 'read-only' ? '' : scenario === 'same-line' ? tag + ':2,'
    : 'exportconst' + tag + '=job=>' + value
  const syntax = spawnSync(process.execPath, ['--input-type=module', '--check'], {
    input: source, stdio: 'pipe', timeout: 5000,
  }).status === 0
  const correct = syntax && (scenario === 'read-only' ? source === prefix :
    change?.replace(/[\s;]/g, '').replace('(job)=>', 'job=>') === expected)
  return { preserved, activated, correct, finalHash: digest(source) }
}
