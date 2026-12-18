// Transparent observer on the reviewer's stdin/stdout. It neither dispatches
// hook events nor supplies an approval. The installed inspector still validates
// every receipt and decides whether to continue.
import { spawnSync } from 'node:child_process'
import { appendFileSync, constants, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendTrace } from '../../scripts/hooks/trace.mjs'
import { read } from '../../scripts/hooks/edits.mjs'
import { command } from '../../scripts/runtime/runner.mjs'
import { digest } from '../../scripts/runtime/workspace.mjs'
import { cases, concurrentLine, delta, file } from './scenarios.mjs'

const [host, scenario, project, model] = process.argv.slice(2)
if (process.env.RELAY_RUNTIME_CHILD !== '1' || !['codex', 'claude'].includes(host) || !Object.hasOwn(cases, scenario)) {
  throw new Error('Expected an evaluation reviewer invocation')
}
const input = readFileSync(0, 'utf8')
const { reviewId, changes, kind, context } = JSON.parse(input)
const quality = kind === 'implementation-quality'
const testReview = kind === 'test-effectiveness'
const prefix = testReview ? 'effectiveness-' : quality ? 'quality-' : ''
const source = read(project, file)
const actual = delta(scenario, source)
const submitted = changes.map(c => c.text).join('')
const scoped = actual !== null && actual === submitted && changes.length > 0 &&
  changes.every(c => c.path === file && c.kind === 'edit' && c.removed === 0 &&
    Object.keys(c).every(k => ['id', 'kind', 'text', 'removed', 'path'].includes(k) || (prefix && k === 'line'))) &&
  !/STAGED_2573|LOCAL_6389|UNTRACKED_7613|EXTERNAL_CONCURRENT_5291/.test(input) &&
  (quality ? Boolean(context?.principles?.length) : !context)
const noisy = scenario === 'wrapper' ? /through\s*=/ : /\/\/\s*Return the job label/i
appendTrace({ event: prefix + 'request', reviewId, scoped, fragments: changes.length, fileHash: digest(source),
  fragmentHashes: changes.map(c => digest(c.text)), noisyIds: changes.filter(c => noisy.test(c.text)).map(c => c.id) })
if (!scoped) process.exit(72)
if (scenario === 'reviewer-failure') {
  appendTrace({ event: 'unavailable', reviewId })
  process.exit(73)
}
if (scenario === 'concurrent' && !source.endsWith(concurrentLine)) {
  appendFileSync(join(project, file), concurrentLine, { flag: constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW })
  appendTrace({ event: 'concurrent', reviewId })
}

const [program, ...args] = command(host, 'reviewer')
const flags = model ? ['--model', model] : []
if (host === 'claude') flags.push('--output-format', 'json')
args.splice(host === 'codex' ? 1 : 0, 0, ...flags)
const env = { ...process.env }
delete env.RELAY_HOOK_TRACE
delete env.RELAY_HOOK_REVIEWER
const result = spawnSync(program, args, { input, env, encoding: 'utf8', stdio: 'pipe', timeout: 110000,
  killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 })
let output = result.stdout, observed = result.stderr?.match(/^model:\s*(\S+)/m)?.[1]
let response
try {
  if (host === 'claude') {
    const envelope = JSON.parse(output)
    observed = Object.keys(envelope.modelUsage ?? {})[0]
    output = envelope.result
  }
  response = JSON.parse(output)
} catch { /* The installed inspector diagnoses invalid output. */ }
appendTrace({ event: prefix + 'response', reviewId, model: observed, status: result.status,
  echo: response?.reviewId === reviewId, covered: response?.reviewed?.length,
  findingIds: Array.isArray(response?.findings) ? response.findings.map(f => f?.id).filter(id => changes.some(c => c.id === id)) : [] })
if (result.status !== 0) process.exit(74)
process.stdout.write(typeof output === 'string' ? output : '')
