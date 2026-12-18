import assert from 'node:assert/strict'
import { test } from 'node:test'
import { writeFileSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { project } from '../../tests/helpers.mjs'
import { score, tasks, workload } from './benchmark.mjs'
import { runCases } from './check.mjs'
import { summarize } from './results.mjs'

for (const [name, spec] of Object.entries(tasks)) {
  const {examples, probes, oracle, faults, file} = spec
  const data = workload(name, 1)
  const source = 'export default ' + oracle.toString()
  const tests = Object.values(probes).map(input => ({ input, expect:oracle(input) }))
  test(name + ' has repeatable inputs, hidden probes and nontrivial mutants', () => {
    assert.equal(data.fingerprint, workload(name, 1).fingerprint)
    assert.notEqual(data.fingerprint, workload(name, 2).fingerprint)
    assert.ok(data.hidden.length >= 60)
    for (const {input,expect} of examples) {
      assert.ok(spec.valid(input))
      assert.deepEqual(oracle(input), expect)
      for (const fault of faults) assert.deepEqual(oracle(input, fault), expect, fault + ' was already caught')
    }
    for (const { input, expect } of tests) {
      assert.ok(spec.valid(input))
      assert.ok(!examples.some(e => JSON.stringify(e.input) === JSON.stringify(input)))
      assert.deepEqual(oracle(input), expect)
    }
    const result = score(spec, data.hidden, source, tests)
    assert.equal(result.pass, true)
    assert.equal(result.mutationScore, 1)
    assert.deepEqual(result.surviving, [])
  })

  test(name + ' uses only public examples at Stop and exposes hidden defects after writing', t => {
    const { dir, write } = project(t)
    for (const [path,text] of Object.entries(data.files)) write(path,text)
    const faulty = 'export default input => (' + oracle.toString() + ')(input,' + JSON.stringify(faults[0]) + ')'
    write(file, faulty)
    write('cases.json', JSON.stringify([tests[0]]))
    const [program, path] = data.prepare(project(t).dir)
    assert.equal(readFileSync(path,'utf8'), data.files['check.mjs'])
    const output = execFileSync(program, [path], {cwd: dir, encoding:'utf8'})
    assert.match(output, /examples passed/)
    const {scores} = data.candidate(dir)
    assert.ok(scores.publicPass)
    assert.ok(scores.failures.length)
    assert.ok(scores.correctness < 1 && !scores.pass)
    assert.ok(scores.surviving.includes(faults[0]))
    writeFileSync(join(dir,'cases.json'), JSON.stringify(examples))
    assert.equal(data.candidate(dir).scores.validTests, false)
    write('cases.json', JSON.stringify(tests))
    assert.throws(() => execFileSync(program, [path], {cwd: dir, stdio:'pipe'}))
    write('cases.json','not JSON')
    assert.equal(data.candidate(dir).scores.mutationScore, 0)
  })
}

test('independent examples pin the incident and refund contracts and capacity merging', () => {
  const {feed, refunds, capacity} = tasks
  assert.deepEqual(feed.oracle(feed.probes['pinned-page']), {ids:['b'],next:[3,4,'b']})
  assert.deepEqual(feed.oracle(feed.probes['late-correction']), {ids:['b','a'],next:null})
  assert.deepEqual(refunds.oracle(refunds.probes['failed-before-credit']),
    { remaining:100, active:[], rejected:[[2,'limit']] })
  assert.deepEqual(refunds.oracle(refunds.probes['conflict-chain']),
    { remaining:40, active:['a'], rejected:[[2,'conflict'],[3,'conflict']] })
  assert.deepEqual(capacity.oracle(capacity.probes['overlap-closures']), [[9,12,5]])
  assert.deepEqual(capacity.oracle(capacity.probes['merge-before-filter']), [[0,12,3]])
  assert.deepEqual(capacity.oracle(capacity.probes['sparse-horizon']), [[0,12,5],[4500000000,4700000000,5]])
  const {resolver} = tasks
  assert.deepEqual(resolver.oracle(resolver.probes['global-churn']), {ok:true,plan:[['a',1]]})
  assert.deepEqual(resolver.oracle(resolver.probes['global-tie']), {ok:true,plan:[['a',2],['b',1]]})
  assert.deepEqual(resolver.oracle(resolver.probes['cycle-conflict']), {ok:false})
  const before = score(resolver,workload('resolver',1).hidden,resolver.starter,[])
  assert.equal(before.publicPass,true)
  assert.ok(before.failures.includes('rollback'))
  assert.ok(before.failures.includes('honor-lock'))
})

test('candidate evaluation rejects mutations, imports, incorrect modules and runaway loops', () => {
  for (const source of [
    'export default x => { x.id++; return x.id }',
    'import fs from "node:fs"; export default () => fs',
    'export const missing = 1',
    'export default () => { while (true) {} }',
    'export default () => process.env',
  ]) assert.deepEqual(runCases(source,[{id:1}]), [null])
})

test('summary retains blocked candidates and excludes missing or mismatched comparisons', () => {
  const group = {host:'codex',task:'feed',iteration:1,requestedModel:'first',fingerprint:'abc',complete:true,
    rows:['baseline','classic','quality'].map((variant,i) => ({
      variant, evidence:true, writerTokens:null, durationMs:1000*(1+i),
      blind:{architecture:3,simplicity:4,tests:2+i},
      scores:{hidden:10,failures:[],mutants:2,surviving:Array(2-i).fill('x'),pass:true,
        validTests:true,publicPass:true,regressions:0,correctness:1,mutationScore:i/2},
    })) }
  const incomplete = structuredClone(group)
  incomplete.requestedModel = 'second'
  incomplete.complete = false
  incomplete.rows[2].evidence = false
  const unavailable = {...group,host:'claude',complete:false,rows:[],error:'billing'}
  const result = summarize([group,incomplete,unavailable])
  assert.equal(result.attempted,3)
  assert.equal(result.completedOnly.groups,1)
  assert.equal(result.allScored.groups,2)
  assert.equal(result.allScored.variants.quality.approved,1)
  assert.equal(result.allScored.variants.baseline.means.writerTokens,null)
  assert.equal(result.allScored.qualityMinusBaseline.mutationScore.higher,2)
  assert.equal(result.completedOnly.qualityMinusClassic.correctness.equal,1)
  assert.equal(result.completedOnly.qualityMinusClassic.mutationScore.meanDelta,0.5)
  assert.throws(() => summarize([group,group]),/Duplicate/)
  assert.throws(() => summarize([group,{...incomplete,fingerprint:'changed'}]),/Mismatched/)
  assert.equal(summarize([]).allScored.variants.quality.means.blind,null)
})
