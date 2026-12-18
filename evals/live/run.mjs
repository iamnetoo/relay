import { parseArgs } from 'node:util'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { assess, summary } from './assertions.mjs'
import { cases, inactive, outcome, prepare } from './scenarios.mjs'
import { codexConfig, launch, version } from './hosts.mjs'

const help = `Usage: npm run eval:live -- --host codex|claude|all [--scenario NAME] [--repeat 1]
  [--reviewer same|codex|claude|all] [--model ID] [--reviewer-model ID]
  [--timeout 300000] [--report FILE] [--dry-run]
Runs real, potentially billable CLI sessions unless --dry-run is set.
By default each host uses its own reviewer and runs all cases. Repeat
--scenario to select multiple cases. Scenarios: ${Object.keys(cases).join(', ')}`

const hosts = ['codex', 'claude']
function select(value) {
  if (value === 'all') return hosts
  if (!hosts.includes(value)) throw new Error('Choose codex, claude or all')
  return [value]
}

function integer(value, max) {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new Error('Expected an integer between 1 and ' + max)
  return n
}

function plan(options) {
  const scenarios = options.scenario ?? Object.keys(cases)
  if (scenarios.some(name => !Object.hasOwn(cases, name))) throw new Error('Unknown scenario. See --help')
  const repeat = integer(options.repeat ?? '1', 100)
  const timeout = integer(options.timeout ?? '300000', 3600000)
  const jobs = []
  for (const host of select(options.host)) {
    const reviewers = options.reviewer === 'same' ? [host] : select(options.reviewer)
    for (const reviewer of reviewers) {
      for (const scenario of scenarios) {
        for (let iteration = 1; iteration <= repeat; iteration++) {
          jobs.push({ host, scenario, iteration, reviewer, model: options.model, reviewerModel: options['reviewer-model'], timeout })
        }
      }
    }
  }
  return jobs
}

async function exercise(job, dry) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'relay-live-')))
  const { host, reviewer, scenario } = job
  const row = { ...job, eligible: !inactive.includes(scenario) }
  try {
    row.hostVersion = version(host)
    row.reviewerVersion = reviewer === host ? row.hostVersion : version(reviewer)
    const fixture = prepare(dir, host)
    if (dry) {
      if (host === 'codex') await codexConfig(dir, fixture.project)
      return { ...row, prepared: true }
    }
    const writer = await launch(dir, fixture, job)
    const events = readFileSync(fixture.trace, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
    const result = outcome(fixture, scenario, writer.answer)
    return { ...row, writerModel: writer.observed ?? events.find(e => e.host && e.model)?.model ?? null,
      observedReviewerModel: events.find(e => e.event === 'response' && e.model)?.model ?? null,
      writerStatus: writer.status, events, ...assess(scenario, events, writer, result) }
  } catch (error) {
    return { ...row, pass: false, failures: [error.message] }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    host: { type: 'string' }, reviewer: { type: 'string', default: 'same' },
    scenario: { type: 'string', multiple: true }, repeat: { type: 'string' }, timeout: { type: 'string' },
    model: { type: 'string' }, 'reviewer-model': { type: 'string' }, report: { type: 'string' },
    'dry-run': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } })
  if (values.help || !values.host) {
    console.log(help)
    if (!values.help) process.exitCode = 2
    return
  }
  const dry = Boolean(values['dry-run'])
  const jobs = plan(values)
  if (values.report) writeFileSync(values.report, '', { flag: 'wx', mode: 0o600 })
  console.error(dry ? 'Preflight only. No model calls.' : jobs.length + ' native writing sessions plus independent reviews. Provider charges may apply.')
  const rows = []
  for (const job of jobs) {
    const row = await exercise(job, dry)
    rows.push(row)
    console.error(row.prepared ? 'READY' : row.pass ? 'PASS' : 'FAIL', job.host, job.reviewer, job.scenario,
      job.iteration, row.failures?.join(', ') ?? '')
    if (!row.prepared && !row.pass) process.exitCode = 1
  }
  const report = { dry, timestamp: new Date().toISOString(), rows, summary: dry ? null : summary(rows) }
  if (values.report) writeFileSync(values.report, JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report))
}

main().catch(error => { console.error(error.message); process.exitCode = 2 })
