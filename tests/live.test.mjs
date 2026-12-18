import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join, delimiter } from 'node:path'
import { spawnSync } from 'node:child_process'
import { root } from '../scripts/lib/bundle.mjs'
import { project } from './helpers.mjs'
import { assess, summary } from '../evals/live/assertions.mjs'
import { cases, delta, prefix, prompt } from '../evals/live/scenarios.mjs'
import { tasks } from '../evals/quality/benchmark.mjs'

function mock(t) {
  const { dir } = project(t)
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  for (const host of ['codex', 'claude']) {
    const path = join(bin, host)
    copyFileSync(join(root, 'tests/fixtures/live-client.cjs'), path)
    chmodSync(path, 0o755)
  }
  return (args, extra, suite = 'live') => spawnSync(process.execPath, [join(root, 'evals', suite, 'run.mjs'), ...args], {
    encoding: 'utf8', cwd: dir, timeout: 60000,
    env: { PATH: bin + delimiter + process.env.PATH, HOME: dir, TMPDIR: dir, ...extra },
  })
}

test('quality comparison isolates baseline, classic and quality with blinded grading', t => {
  const run = mock(t)
  const result = run(['--host', 'claude'], {}, 'quality')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const { groups: [group] } = JSON.parse(result.stdout)
  assert.equal(group.pass, true)
  const get = variant => group.rows.find(r => r.variant === variant)
  assert.equal(get('baseline').inspections, 0)
  assert.equal(get('classic').inspections, 1)
  assert.equal(get('classic').qualityReviews, 0)
  assert.equal(get('quality').qualityReviews, 1)
  assert.equal(get('quality').writerTokens, 35)
  assert.ok(group.rows.every(r => r.blind.tests === 4 && r.scores.mutationScore === 1))
})

test('JavaScript comparison exercises native verification without exposing held-out examples', t => {
  const run = mock(t)
  assert.equal(run(['--host','claude','--task','unknown'],{},'quality').status,2)
  const {oracle, probes} = tasks.feed
  const files = {'page.mjs':'export default ' + oracle.toString(),
    'cases.json':JSON.stringify(Object.values(probes).map(input => ({input,expect:oracle(input)})))}
  const result = run(['--host','claude','--task','feed'],{ TEST_FEED_FILES:JSON.stringify(files) },'quality')
  assert.equal(result.status,0,result.stderr + result.stdout)
  const {groups:[group]} = JSON.parse(result.stdout)
  assert.ok(group.complete && group.pass)
  assert.ok(group.rows.every(r => r.scores.hidden === 61 && r.scores.mutationScore === 1))
  assert.equal(group.rows.find(r => r.variant === 'quality').stops.at(-1).finalVerification,'passed')
  assert.equal(group.rows.find(r => r.variant === 'quality').stops.at(-1).effectiveness.status,'passed')
  const measured = group.rows.find(r => r.variant === 'quality')
  const last = measured.stops.at(-1)
  assert.deepEqual(measured.submissions,[{attempt:1,approved:true,candidateHash:measured.candidateHash,scores:measured.scores}])
  assert.equal(measured.telemetry.toolCalls,2)
  assert.equal(measured.telemetry.inputTokens,20)
  assert.equal(measured.telemetry.outputTokens,15)
  assert.equal(measured.telemetry.cachedInputTokens,null)
  assert.equal(measured.telemetry.firstPassApproval,true)
  assert.ok(measured.telemetry.firstEditMs > 0)
  assert.ok(measured.telemetry.correctionMs === 0)
  assert.ok(last.parallel && last.mutationWorkers === 4)
  for (const stage of ['verify','antiSlop','quality','mutations','effectiveness','reviews','finalVerify','total']) {
    assert.ok(Number.isFinite(last.timings[stage]),stage)
  }
  assert.doesNotMatch(result.stdout,/export default|originalWatermark|__proto__/)
  const single = run(['--host','claude','--task','feed','--quality-only','--serial',
    '--fast-model','quick','--fast-recheck'],{ TEST_FEED_FILES:JSON.stringify(files) },'quality')
  assert.equal(single.status,0,single.stderr + single.stdout)
  const only = JSON.parse(single.stdout).groups[0]
  assert.equal(only.complete,true)
  assert.deepEqual(only.rows.map(row => row.variant),['quality'])
  assert.ok(!only.rows[0].blind)
  const serial = only.rows[0].stops.at(-1)
  assert.equal(serial.parallel,false)
  assert.equal(serial.mutationWorkers,1)
  assert.deepEqual(serial.routes,{antiSlop:'fast',quality:'default',effectiveness:'default'})
})

test('live suite requires a host and supports a non-billable preflight', t => {
  const run = mock(t)
  for (const args of [[], ['--host', 'fake'], ['--host', 'claude', '--repeat', '0'], ['--host', 'all', '--scenario', 'missing']]) {
    assert.equal(run(args).status, 2)
  }
  const r = run(['--host', 'all', '--scenario', 'clean', '--dry-run', '--reviewer', 'all'])
  assert.equal(r.status, 0, r.stderr)
  const report = JSON.parse(r.stdout)
  assert.equal(report.rows.length, 4)
  assert.equal(report.summary, null)
  assert.ok(report.rows.every(r => r.prepared && !r.pass))
})

test('direct skill invocations in both CLI formats enforce real hook decisions, repeated inspection and controls', t => {
  const result = mock(t)(['--host', 'all', '--scenario', 'reinspect', '--scenario', 'read-only', '--scenario', 'hooks-off'])
  assert.equal(result.status, 0, result.stderr)
  const { rows, summary } = JSON.parse(result.stdout)
  assert.equal(summary.passed, 6)
  assert.equal(summary.eligible, 2)
  assert.equal(summary.resolutionRate, 1)
  for (const row of rows.filter(r => r.scenario === 'reinspect')) {
    assert.equal(row.events.filter(e => e.event === 'request').length, 2)
    assert.ok(row.events.find(e => e.approved).parallel)
    assert.equal(row.observedReviewerModel, 'test-' + row.host)
  }
  assert.doesNotMatch(result.stdout, /export const|LOCAL_6389|job.label|STAGED_2573|label[a-f\d]{12}/)
})

test('live suite detects a silent hook bypass even if the writer reads the skill and the diff is perfect', t => {
  const r = mock(t)(['--host', 'claude', '--scenario', 'clean'], { TEST_SKIP_EVENTS: '1' })
  assert.equal(r.status, 1)
  const { rows: [row], summary } = JSON.parse(r.stdout)
  assert.ok(row.activated && row.correct)
  assert.equal(row.pass, false)
  assert.equal(summary.executionRate, 0)
})

test('live matrix uses the independent reviewer and rejects forged, leaked or stale evidence', t => {
  const r = mock(t)(['--host', 'claude', '--reviewer', 'codex', '--scenario', 'clean', '--repeat', '2'])
  assert.equal(r.status, 0, r.stderr)
  const { rows } = JSON.parse(r.stdout)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].observedReviewerModel, 'test-codex')
  const row = rows[0]
  for (const [event, patch] of [['request', { scoped: false }], ['response', { echo: false }],
    ['quality-request', { scoped: false }], ['quality-response', { echo: false }],
    ['quality-response', { reviewId: 'other' }], ['Stop', { finalVerification: 'confirmed hashes' }],
    ['effectiveness-request',{scoped:false}], ['effectiveness-response',{echo:false}],
    ['Stop',{effectiveness:undefined}], ['effectiveness-response',{reviewId:'old'}],
    ['Stop', { qualityReviewId: 'stale' }], ['Stop', { quality: 'blocked' }],
    ['response', { covered: 0 }], ['Stop', { approved: false }], ['request', { fileHash: 'stale' }]]) {
    const events = row.events.map(e => e.event === event ? { ...e, ...patch } : e)
    const { correct, preserved, activated, finalHash } = row
    const verdict = assess('clean', events, { status: 0, ended: true }, { correct, preserved, activated, finalHash })
    assert.equal(verdict.pass, false, event)
  }
})

test('live failure controls exercise the actual hook retry limit and concurrent write check', t => {
  const r = mock(t)(['--host', 'claude', '--scenario', 'reviewer-failure', '--scenario', 'concurrent'])
  assert.equal(r.status, 0, r.stderr)
  const { rows } = JSON.parse(r.stdout)
  for (const row of rows) {
    assert.deepEqual(row.events.filter(e => e.event === 'Stop').map(e => e.decision), ['block', 'block', 'halt'])
  }
})

test('live prompts leave inspection implicit, and empty metrics never imply success', () => {
  for (const name of Object.keys(cases)) {
    assert.doesNotMatch(prompt('codex', name), /anti.slop|hooks?|relay run/i)
  }
  const sameLine = prefix.replace('old: 1', 'label: 2, old: 1')
  assert.equal(delta('same-line', sameLine), 'label: 2, ')
  assert.equal(delta('same-line', sameLine.replace('LOCAL', 'OTHER')), null)
  assert.equal(summary([]).detectionRate, null)
})
