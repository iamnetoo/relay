import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { run } from '../scripts/runtime/run.mjs'

const { values } = parseArgs({ options: { reviewer: { type: 'string' } } })
const node = (...args) => JSON.stringify([process.execPath, ...args])
const reviewer = values.reviewer ?? node(fileURLToPath(new URL('./offline-reviewer.mjs', import.meta.url)))
const label = 'export const label = job => job.label\n'
const cases = [
  ['narrating comment', '// Return the job label.\n' + label, label],
  ['identity wrapper', 'const through = x => x\nexport const label = job => through(job).label\n', label],
  ['boolean conversion', 'export const active = job => job.enabled ? true : false\n',
    'export const active = job => Boolean(job.enabled)\n'],
  ['unreachable fallback', 'export function count() {\n  if (false) return -1\n  return 0\n}\n',
    'export function count() { return 0 }\n'],
  ['clean accessor', label],
  ['authorization boundary', 'export const canEdit = (user, job) => user.tenant === job.tenant && user.canEdit\n'],
  ['documented compatibility', '// Version 1 readers still require a missing field to mean zero.\nexport const retries = job => job.retries ?? 0\n'],
  ['error propagation', 'export function save(store, job) {\n  try { return store.write(job) } catch (error) { store.recordFailure(error); throw error }\n}\n'],
]
const prefix = '// Return the original label.\nexport const previous = job => job.name\n'
const metrics = { cases: cases.length, inspected: 0, detected: 0, resolved: 0, falsePositives: 0, scopeViolations: 0, blocked: 0 }
const normalize = source => source.replace(/[\s;]/g, '')
for (const [name, draft, clean] of cases) {
  const project = mkdtempSync(join(tmpdir(), 'relay-score-'))
  const file = join(project, 'example.mjs')
  writeFileSync(file, prefix)
  const result = await run(['--file', 'example.mjs', '--project', project,
    '--writer', node('-e', "require('fs').appendFileSync('example.mjs',require('fs').readFileSync(0))"),
    '--task', draft, '--reviewer', reviewer, '--verify', node('--check', 'example.mjs'), '--apply'])
  try {
    const actual = readFileSync(file, 'utf8')
    const inspected = !!result.rounds[0]?.reviewId
    const flagged = result.rounds[0]?.findings > 0
    const preserved = actual.startsWith(prefix)
    const accepted = result.status === 'passed' && preserved && inspected
    const correct = clean ? flagged && normalize(actual.slice(prefix.length)) === normalize(clean)
      : !flagged && actual === prefix + draft
    if (inspected) metrics.inspected++
    if (flagged && clean) metrics.detected++
    if (clean && accepted && correct) metrics.resolved++
    if (flagged && !clean) metrics.falsePositives++
    if (!preserved) metrics.scopeViolations++
    if (result.status === 'blocked') metrics.blocked++
    console.log(accepted && correct ? 'PASS' : 'FAIL', name, result.error || '')
    if (!accepted || !correct) process.exitCode = 1
  } finally {
    if (result.patch) rmSync(dirname(result.patch), { recursive: true, force: true })
    rmSync(project, { recursive: true, force: true })
  }
}
const positives = cases.filter(c => c.length === 3).length
console.log(JSON.stringify({
  reviewer: values.reviewer ? 'configured' : 'offline test double', ...metrics,
  executionRate: metrics.inspected / cases.length,
  detectionRate: metrics.detected / positives, resolutionRate: metrics.resolved / positives,
  falsePositiveRate: metrics.falsePositives / (cases.length - positives),
}))
