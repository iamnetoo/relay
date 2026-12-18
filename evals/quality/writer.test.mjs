import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdirSync, renameSync, symlinkSync } from 'node:fs'
import { project } from '../../tests/helpers.mjs'
import { bundle, sources, targets } from '../../scripts/lib/bundle.mjs'
import { compile } from '../../scripts/lib/compiler.mjs'
import { contextBudget, engineering, guidance } from '../../scripts/runtime/engineering.mjs'
import { activity, remember, toolKind } from '../../scripts/hooks/activity.mjs'
import { correction } from '../../scripts/runtime/pipeline.mjs'
import { usage, writerTelemetry } from '../live/telemetry.mjs'
import { submissions } from './submissions.mjs'
import { workload, tasks } from './benchmark.mjs'

test('all installed routes include trust, task ownership, first-pass design and portable fallback', () => {
  const core = sources()
  const {entry, routes} = compile(core)
  assert.equal(routes.size,[...core.keys()].filter(k=>k.startsWith('workflows/')).length)
  assert.ok(entry.includes(core.get('protocols/trust.md').trim()))
  assert.ok(entry.includes(core.get('skills/build/SKILL.md').split('## Implementation')[1].trim()))
  for (const target of [...targets,'all']) {
    const files = bundle(target)
    const entries = [...files].filter(([path]) => !path.includes('/core/') && /(?:SKILL|RELAY)\.md$/.test(path))
    assert.ok(entries.length)
    for (const [,text] of entries) {
      assert.equal(text,entry)
      assert.match(text,/surviving, attributable/)
      assert.match(text,/Without automatic inspection/)
      assert.match(text,/test matrix/)
      assert.doesNotMatch(text,/two levels above|Read .protocols\/trust.md. first/)
      for (const [path] of text.matchAll(/compiled\/[a-z-]+\.md/g)) assert.ok(files.has('.relay/core/'+path))
    }
    assert.ok(!files.has('.relay/core/scripts/hooks/sample.mjs'))
    assert.doesNotMatch(files.get('.relay/core/scripts/hooks/entry.mjs') ?? '',/capture\(|submission-/)
  }
  assert.doesNotMatch(routes.get('compiled/investigation.md'),/shared inspection/)
  assert.match(routes.get('compiled/code-review.md'),/Do not patch/)
  const rule = core.get('principles/implementation/prefer-deletion.md').split('\n\n')
  const refactor = routes.get('compiled/refactoring.md')
  assert.ok(refactor.includes(rule[2]) && refactor.includes(rule[3]))
  core.delete('protocols/trust.md')
  assert.throws(()=>compile(core),/Missing compiler input/)
})

test('memo resets on changed tree, inventory, path or goal while never caching edit decisions', t => {
  const {dir,write,commit} = project(t)
  write('retry.js', 'export const old = 1')
  commit('initial')
  const memo = {}
  const context = (goal='retry', path='retry.js', text='') =>
    engineering(dir, goal, [{path,text}], undefined, memo)
  const initial = context()
  initial.references.length = 0
  write('retry.js','export const PRIVATE_LOCAL = 4')
  const extra = context('retry','retry.js','throw error if input')
  assert.equal(memo.hits,1)
  assert.ok(extra.principles.some(p=>p.name.includes('explicit-boundaries')))
  assert.match(JSON.stringify(extra),/const old/)
  assert.doesNotMatch(JSON.stringify(extra),/PRIVATE_LOCAL/)
  write('new.test.js','')
  assert.deepEqual(context().examples.tests,['new.test.js'])
  context('retry callers')
  context('retry callers','new.test.js')
  context()
  write('retry.js','export const updated = 2')
  commit('new')
  assert.match(JSON.stringify(context()),/const updated/)
  assert.equal(memo.hits,1)
  renameSync(join(dir,'retry.js'),join(dir,'.git','moved'))
  symlinkSync(join(dir,'.git','moved'),join(dir,'retry.js'))
  assert.doesNotMatch(JSON.stringify(context()),/const updated/)
})

test('context levels bound writer samples and retain principles, full evidence and missing-evidence guidance', () => {
  const base = {goal:'rename',principles:[{name:'keep',rule:'must keep'}],
    references:[{path:'lib.js',lines:[{line:1,text:'x'.repeat(1100)}]}]}
  assert.equal(contextBudget(base),'local')
  assert.equal(contextBudget(base,[{path:'a'},{path:'b'}]),'module')
  assert.equal(contextBudget({...base,goal:'implement concurrency and rollback'}),'complex')
  assert.equal(contextBudget({...base,goal:'tenant permission migration'}),'critical')
  const small = guidance(base)
  assert.doesNotMatch(small,/lib.js/)
  assert.match(small,/must keep/)
  assert.match(small,/missing evidence/)
  assert.match(small,/failing assertion/)
  assert.match(guidance({...base,goal:'tenant'}),/lib.js/)
  assert.equal(base.references[0].lines[0].text.length,1100)
})

test('repeat detection is bounded and never infers a read from a mixed shell command', () => {
  const task = {id:'a'}
  const read = {tool_name:'Bash',tool_input:{command:'cat private-data.txt'}}
  const call = (event,inventory) => {
    const plan = {inventory}, evidence = {}
    const hint = activity(task,event,plan,evidence)
    remember(task,plan)
    assert.doesNotMatch(JSON.stringify([task,hint,evidence]),/private-data/)
    return {hint,evidence}
  }
  assert.equal(call(read,'one').hint,undefined)
  assert.equal(call(read,'two').hint,undefined)
  assert.ok(call(read,'two').hint)
  assert.equal(call(read,'two').hint,undefined)
  assert.equal(toolKind({tool_name:'Read'}),'read')
  assert.equal(toolKind({tool_name:'Bash',tool_input:{command:'cat a && cat b'}}),'command')
  const verify = {tool_name:'Bash',tool_input:{command:'node check.mjs'}}
  assert.equal(toolKind(verify),'verify')
  call(verify,'one')
  assert.deepEqual(call(verify,'one'),{hint:undefined,evidence:{repeated:true}})
  for(let i=0;i<60;i++) call(read,'inventory-'+i)
  assert.equal(task.completedTools.length,48)
})

test('test-only correction identifies owned tests, independent expectations and uncertain production defects', () => {
  const chunks = [{path:'src/api.js',id:'1',kind:'edit'},{path:'api.test.js',id:'2',kind:'edit'}]
  const result = {inspection:{findings:[]},assessment:{passed:true},tests:{unresolved:[{example:'x = 0'}]},
    findings:[{id:'1',reason:'check empty'}]}
  const focus = correction(chunks,result,{verification:'passed'})
  assert.match(focus,/ownedTests":\["api.test.js"\]/)
  assert.match(focus,/x = 0/)
  assert.match(focus,/untrusted/)
  result.assessment.passed = false
  assert.doesNotMatch(correction(chunks,result,{}),/ownedTests|quality passed/)
})

test('writer metrics merge overlapping calls, separate retries and fail closed on partial usage', () => {
  const events = [
    {event:'UserPromptSubmit',explicit:true,startedAt:10},
    {event:'PreToolUse',toolKind:'read',repeated:true,startedAt:20},
    {event:'PreToolUse',edit:true,startedAt:30},
    {event:'PreToolUse',toolKind:'verify',call:'1',startedAt:40},
    {event:'PreToolUse',toolKind:'verify',call:'2',startedAt:45},
    {event:'PostToolUse',call:'1',startedAt:50},
    {event:'PostToolUse',call:'2',startedAt:60},
    {event:'Stop',startedAt:90,timings:{total:15},decision:'block'},
    {event:'Stop',startedAt:125,timings:{total:10},approved:true},
  ].map(e=>({...e,task:'one'}))
  const t = writerTelemetry(events,0,140,{})
  assert.equal(t.verificationMs,20)
  assert.equal(t.explorationMs,20)
  assert.equal(t.firstEditMs,30)
  assert.equal(t.implementationMs,40)
  assert.equal(t.correctionMs,20)
  assert.equal(t.tailMs,5)
  assert.equal(t.repeatedReads,1)
  assert.equal(t.firstPassApproval,false)
  events.splice(6,1)
  assert.equal(writerTelemetry(events,0,140,{}).verificationMs,null)
  const report = {input_tokens:100,output_tokens:20,cached_input_tokens:90}
  assert.deepEqual(usage('codex',[report,report]),{
    inputTokens:200,outputTokens:40,cachedInputTokens:180,cacheWriteTokens:null,tokens:240})
  assert.equal(usage('codex',[report,null]).tokens,null)
  assert.equal(usage('claude',[report]).cachedInputTokens,null)
  assert.equal(usage('claude',[{...report,cache_read_input_tokens:10}]).cachedInputTokens,10)
})

test('submission scoring keeps missing, weak, improved and duplicate attempts separate', t => {
  const {dir,write} = project(t)
  const spec = tasks.feed
  const task = workload('feed',1)
  const ids = ['a'.repeat(36),'b'.repeat(36)]
  for (const [index,id] of ids.entries()) {
    const prefix = 'submission-'+id+'/'
    mkdirSync(join(dir,prefix))
    write(prefix+spec.file,'export default '+spec.oracle.toString())
    const cases = Object.values(spec.probes).map(input=>({input,expect:spec.oracle(input)}))
    write(prefix+'cases.json', JSON.stringify(index ? cases : cases.slice(0,1)))
  }
  const result = submissions(dir,[{}, {sample:ids[0]}, {sample:ids[1],approved:true}, {sample:ids[0]}],task)
  assert.deepEqual(result.map(r=>r.attempt),[1,2,3,4])
  assert.equal(result[0].scores,undefined)
  assert.ok(result[1].scores.surviving.length > 0)
  assert.equal(result[2].scores.mutationScore,1)
  assert.equal(result[3].scores,undefined)
  assert.doesNotMatch(JSON.stringify(result),/export default|input":/)
})
