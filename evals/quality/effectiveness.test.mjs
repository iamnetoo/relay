import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { project } from '../../tests/helpers.mjs'
import { candidates, probeChanges } from '../../scripts/runtime/mutations.mjs'
import { effectiveness, reviewTests } from '../../scripts/runtime/effectiveness.mjs'
import { snapshot } from '../../scripts/runtime/workspace.mjs'
import { summarize } from './results.mjs'

const node = code => [process.execPath,'-e',code]
const fragment = {id:'1',path:'logic.mjs',kind:'edit',text:'value <= limit',start:0}
const survived = {probes:[{probe:'1',id:'1',offset:6,from:'<=',to:'<',outcome:'survived'}]}

function challenge(patch, recheck) {
  const reviewer = node(`
    const {reviewId} = JSON.parse(require('node:fs').readFileSync(0))
    const c = {id:'1',invariant:'inclusive',fault:'excludes limit',example:'limit itself',verdict:'gap',probe:'1'}
    const f = {id:'1',reason:'Check value equal to limit',evidence:'<='}
    const r = {reviewId,reviewed:['1'],challenges:[c],findings:[f]}
    ${patch}
    console.log(JSON.stringify(r))
  `)
  return reviewTests([fragment],'goal',{},survived,reviewer,2000,recheck)
}

for (const [name, patch, reason] of [
  ['replayed ID',"r.reviewId='stale'",/stale/],
  ['missing coverage','r.reviewed=[]',/coverage/],
  ['empty assessment','r.challenges=[]',/Missing test challenges/],
  ['forgotten survivor','delete c.probe',/Unreviewed/],
  ['duplicate probe','r.challenges.push(c)',/Invalid survivor/],
  ['survivor claimed as killed',"c.verdict='covered'",/Invalid survivor/],
  ['missing feedback','r.findings=[]',/Missing test finding/],
  ['foreign fragment',"f.id='2'",/out-of-scope/],
  ['foreign evidence',"f.evidence='unrelated'",/out-of-scope/],
  ['proposed replacement',"f.replacement='throw new Error()'",/out-of-scope/],
]) {
  test('test effectiveness rejects ' + name, () => assert.rejects(() => challenge(patch), reason))
}

test('material uncertainty and real gaps block, equivalent mutants are disclosed', async () => {
  assert.equal((await challenge('')).passed,false)
  assert.equal((await challenge("c.verdict='unknown';r.findings=[]")).passed,false)
  const equivalent = await challenge("c.verdict='equivalent';c.example='limit is excluded by contract';r.findings=[]")
  assert.equal(equivalent.passed,true)
  assert.equal(equivalent.counts.equivalent,1)
})

test('rechecks cover all previous obligations exactly once and still account for survivors', async () => {
  const { unresolved } = await challenge('')
  await assert.rejects(() => challenge('',unresolved),/Missing test recheck/)
  await assert.rejects(() => challenge("c.recheck='2'",unresolved),/Invalid test recheck/)
  await assert.rejects(() => challenge("c.recheck='1';r.challenges.push(c)",unresolved),/Invalid test recheck/)
  await assert.rejects(() => challenge("c.recheck='1';delete c.probe",unresolved),/Unreviewed surviving/)
  assert.equal((await challenge("c.recheck='1'",unresolved)).passed,false)
})

test('reassesses test edits but resets prior challenges when behavior or contract changes', async () => {
  const reviewer = node(`
    const {reviewId, changes, recheck} = JSON.parse(require('node:fs').readFileSync(0))
    const id = changes.find(c => c.path==='logic.mjs').id
    const challenge = {id, invariant:'inclusive',fault:'wrong limit',example:'exact limit',
      verdict:'unknown',recheck:recheck[0]?.key}
    console.log(JSON.stringify({reviewId,reviewed:changes.map(c=>c.id),challenges:[challenge],findings:[]}))
  `)
  async function attempt(chunks,previous,contract) {
    const evidence = {}
    const result = await effectiveness({chunks,goal:'inclusive',checks:{contract},verify:null,
      reviewer,timeout:3000,fresh:()=>{},evidence,previous})
    assert.equal(result.passed,false)
    assert.equal(evidence.effectiveness.mutationRun,'not run')
    return {count:evidence.effectiveness.rechecking,previous:result.followup}
  }
  const {previous} = await attempt([fragment])
  const tests = {...fragment,path:'cases.json',text:'[1,2]'}
  assert.equal((await attempt([tests,{...fragment,id:'2'}],previous)).count,1)
  assert.equal((await attempt([{...fragment,text:'value < limit'}],previous)).count,0)
  assert.equal((await attempt([fragment],previous,'different rule')).count,0)
})

test('operator selection preserves same-line edits, test files, quoted text and partial tokens', async t => {
  const {dir,write} = project(t)
  const prefix = 'const old = x => x >= 5; const compare = (value, limit) => '
  const source = prefix + fragment.text + " // a === b\nconst s = 'true && false'\n"
  write(fragment.path,source)
  const c = {...fragment,start:prefix.length,text:source.slice(prefix.length)}
  const plan = candidates([c,{...c,path:'tests/a.js'},{...c,path:'a.test.js'},{...c,path:'tests.js'}],dir)
  assert.deepEqual(plan,[{id:'1',offset:6,from:'<=',to:'<'}])
  assert.deepEqual(candidates([{...c,text:'value <'}],dir),[])
  assert.throws(() => candidates([{...c,start:0}],dir),/Stale/)
  assert.equal((await probeChanges(dir,null,[c],null,2000)).status,'not run')
  await assert.rejects(() => probeChanges(dir,snapshot(dir,[]),[c],node(''),2000),/missing from verification snapshot/)
  assert.equal((await probeChanges(dir,snapshot(dir,[fragment.path]),[c],node('process.exit(1)'),3000)).probes[0].outcome,'rejected')
  assert.equal(readFileSync(join(dir,fragment.path),'utf8'),source)
})

test('mutation infrastructure failures and verifier edits do not count as killed mutants', async t => {
  const {dir,write} = project(t)
  write(fragment.path,fragment.text)
  const state = snapshot(dir,[fragment.path])
  for (const [program,error] of [
    ['process.exit(2)',/verify failed/],
    ["require('node:fs').appendFileSync('logic.mjs','//changed');process.exit(1)",/Stale/],
    ['while (true) {}',/verify failed/],
  ]) await assert.rejects(() => probeChanges(dir,state,[fragment],node(program),600),error)
  assert.equal(readFileSync(join(dir,fragment.path),'utf8'),fragment.text)
})

test('held-out detection counts stay separate from local trials and approval', () => {
  const group = {qualityOnly:true,task:'feed',fingerprint:'same',iteration:1,requestedModel:'one',
    complete:true,modelVerified:true,rows:[{variant:'quality',evidence:true,
      scores:{hidden:61,failures:[],mutants:8,surviving:['ties'],publicPass:true,pass:true,validTests:true,regressions:0},
      stops:[{approved:true,finalVerification:'passed',
        effectiveness:{reviewId:'new',status:'passed',survived:1,rejected:9,invalid:0}}]}]}
  const blocked = structuredClone(group)
  blocked.requestedModel = 'two'
  blocked.rows[0].stops[0].approved = false
  blocked.rows[0].evidence = false
  const result = summarize([group,blocked])
  assert.equal(result.allScored.killed,14)
  assert.equal(result.allScored.mutants,16)
  assert.equal(result.completedOnly.killed,7)
  assert.equal(result.modelVerified,2)
  assert.equal(result.localTrials.reached,2)
  assert.equal(result.localTrials.rejected,18)
  assert.equal(result.incomplete.length,1)
  assert.throws(() => summarize([group,{...group,qualityOnly:false}]),/Separate/)
})
