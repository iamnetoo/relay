import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { project } from '../../tests/helpers.mjs'
import { guidance } from '../../scripts/runtime/engineering.mjs'
import { executionOptions, route } from '../../scripts/runtime/performance.mjs'
import { reviewBatch, reviewScope } from '../../scripts/runtime/pipeline.mjs'
import { probeChanges } from '../../scripts/runtime/mutations.mjs'
import { snapshot } from '../../scripts/runtime/workspace.mjs'
import { tasks, workload } from './benchmark.mjs'
import { performanceReport } from './performance.mjs'

const node = code => [process.execPath,'-e',code]
const code = {id:'1',path:'lib.js',text:'const eligible = n => n >= 5',start:0,kind:'create'}
const example = {id:'2',path:'lib.test.js',text:'eligible(5)',start:0,kind:'create'}
const settings = executionOptions(['codex'],{})
const context = {goal:'include 5',principles:[{name:'limit',rule:'check equality'}],
  references:[{path:'old.js',lines:[{line:1,text:'export const old = 5'}]}]}

test('incremental review binds clean production receipts to inputs, scope, contract and policy', () => {
  const options = {settings,context,chunks:[code,example],contract:'public',checks:{verification:'passed'},
    commands:{antiSlop:'codex'},verify:['node','check.js'],state:{hash:'new',
      files:new Map([['lib.js','code'],['lib.test.js','test'],['deps.js','dependency']])}}
  const key = reviewScope(options).key
  const previous = {key,hash:'old',anti:'a',quality:'q',followup:{items:[{key:'1'}]}}
  const check = changes => reviewScope({...options,previous,...changes})
  assert.deepEqual(check({}).targets,[example])
  assert.equal(check({chunks:[{...example,id:'1'},{...code,id:'2'}]}).hit,true)
  for (const change of [
    {previous:undefined},{previous:{...previous,quality:null}},{previous:{...previous,hash:'new'}},
    {state:null},{settings:{...settings,incremental:false}},{settings:{...settings,fast:'other'}},
    {settings:{...settings,policy:'changed'}},{contract:'different'},{verify:['changed']},
    {commands:{antiSlop:'claude'}},{context:{...context,goal:'changed'}},
    {state:{hash:'new',files:new Map([...options.state.files,['deps.js','changed']])}},
    {chunks:[{...code,text:'new implementation'},example]},
    {chunks:[code,{...example,kind:'delete',text:''}]},
    {chunks:[code,{...example,path:'new.js'}]},
  ]) assert.equal(check(change).hit,false)
})

test('parallel reviews actually overlap, retain separate receipts and merge findings', async t => {
  const {dir} = project(t)
  const adapter = JSON.stringify(node(`
    const fs = require('node:fs')
    const {reviewId,changes,dimensions,mutations} = JSON.parse(fs.readFileSync(0))
    const path = ${JSON.stringify(dir)}
    const role = dimensions ? 'quality' : mutations ? 'tests' : 'anti'
    fs.writeFileSync(path+'/'+role,reviewId)
    const deadline = Date.now()+4000
    while(!['quality','tests','anti'].every(n=>fs.existsSync(path+'/'+n))){
      if(Date.now()>deadline) process.exit(2)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10)
    }
    const r={reviewId,reviewed:changes.map(c=>c.id),findings:[]}
    if(dimensions) r.assessments=Object.fromEntries(dimensions.map(d=>[d,'pass']))
    else if(mutations) {
      r.challenges=[{id:'1',invariant:'inclusive',fault:'strict',example:'at 5',verdict:'gap'}]
      r.findings=[{id:'1',reason:'boundary',evidence:'>='}]
    } else r.findings=[{id:'1',reason:'redundant'}]
    console.log(JSON.stringify(r))
  `))
  const evidence = {}
  const commands = {antiSlop:adapter,quality:adapter,effectiveness:adapter}
  const result = await reviewBatch({commands,settings,context,checks:{},chunks:[code],fresh:()=>{},timeout:6500,evidence})
  assert.deepEqual(result.findings.map(f=>f.reason),['redundant','boundary'])
  assert.equal(result.cache,undefined)
  const ids = ['anti','quality','tests'].map(n=>readFileSync(join(dir,n),'utf8'))
  assert.equal(new Set(ids).size,3)
  assert.deepEqual(ids,[evidence.reviewId,evidence.qualityReviewId,evidence.effectiveness.reviewId])
  for(const name of ['antiSlop','quality','mutations','effectiveness']) assert.ok(evidence.timings[name]>=0)
  assert.doesNotMatch(JSON.stringify(evidence), /eligible|old\.js|boundary|redundant/)
})

test('mutation pool runs isolated concurrent trials with stable IDs and the same verdicts', async t => {
  const {dir,write} = project(t)
  const barrier = project(t).dir
  const text = 'const fits = x => x >= 1 && x <= 5 || x === 10'
  write('lib.js',text)
  const state = snapshot(dir,['lib.js'])
  const verify = concurrent => node(`
    const fs = require('node:fs')
    const file = fs.readFileSync('lib.js','utf8')
    const path = ${JSON.stringify(barrier)}
    if (${concurrent}) {
      fs.writeFileSync(path+'/trial-'+process.pid,process.cwd())
      const until = Date.now()+3000
      while (fs.readdirSync(path).filter(p=>p.startsWith('trial-')).length<2) {
        if(Date.now()>until) process.exit(2)
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10)
      }
    }
    process.exit(file.includes('!==') ? 0 : 1)
  `)
  const parallel = await probeChanges(dir,state,[{...code,text}],verify(true),7000,2)
  const serial = await probeChanges(dir,state,[{...code,text}],verify(false),7000,1)
  assert.deepEqual(parallel,serial)
  const roots = readdirSync(barrier).filter(n=>n.startsWith('trial-')).map(n=>readFileSync(join(barrier,n),'utf8'))
  assert.equal(new Set(roots).size,5)
  assert.equal(readFileSync(join(dir,'lib.js'),'utf8'),text)
  for (const n of [0,5,1.1]) await assert.rejects(probeChanges(dir,state,[code],verify(true),7000,n),/workers/)
})

test('model routing requires opt-in and leaves adapters and complex rechecks unchanged', () => {
  const env = {RELAY_FAST_MODEL:'quick',RELAY_REVIEW_MODEL:'primary',RELAY_FAST_RECHECK:'on'}
  const options = executionOptions(['codex'],env)
  for (const name of ['codex','claude']) {
    assert.ok(route(name,'antiSlop',options,{}).includes('quick'))
    assert.ok(route(name,'effectiveness',options,{},true).includes('quick'))
    assert.ok(route(name,'effectiveness',options,{},false).includes('primary'))
    assert.ok(route(name,'quality',options,{},true).includes('primary'))
    assert.ok(!route(name,'antiSlop',settings,{}).includes('--model'))
    assert.throws(() => route(name,'antiSlop',{...options,fast:'--flag'},{}),/Invalid reviewer model/)
  }
  assert.deepEqual(route('["custom"]','antiSlop',options,{}),['custom'])
  assert.equal(executionOptions(['["custom"]'],{}).parallel,false)
  assert.equal(executionOptions(['codex'],{RELAY_PARALLEL:'off'}).parallel,false)
  assert.throws(()=>executionOptions(['codex'],{RELAY_MUTATION_WORKERS:8}),/workers/)
})

test('guidance deduplicates within one task and always sends new evidence', () => {
  const seen = []
  const initial = guidance(context,true,seen)
  assert.match(initial,/test matrix/)
  assert.match(initial,/old.js/)
  assert.equal(guidance(context,true,seen),'')
  const extra = guidance({...context,principles:[...context.principles,{name:'new',rule:'additional'}]},true,seen)
  assert.equal(extra,'new — additional')
  assert.equal(guidance(context,true,[]),initial)
})

function panel(durationMs) {
  return ['first','second'].flatMap(model=>Object.keys(tasks).map(task=>{
    const {fingerprint,hidden} = workload(task,1)
    const scores = {publicPass:true,validTests:true,pass:true,failures:[],regressions:0,
      hidden:hidden.length,mutants:tasks[task].faults.length,surviving:[]}
    const stop = {approved:true,finalVerification:'passed',reviewId:'a',qualityReviewId:'q',gap:false,
      findings:0,quality:'passed',timings:{total:100,reviews:90},fragments:2,reviewedFragments:2,
      checks:{verification:'passed'},cache:{mode:'full'},effectiveness:{status:'passed',reviewId:'t',
        mutationRun:'executed',rejected:3,survived:0,invalid:0,challenges:{covered:1}}}
    const writerTokens = durationMs * 2
    const candidateHash = 'a'.repeat(64)
    const telemetry = {inputTokens:writerTokens-1000,outputTokens:1000,cachedInputTokens:null,cacheWriteTokens:null,
      toolCalls:3,repeatedCommands:0,repeatedReads:0,contextHits:1,firstPassApproval:true,
      setupMs:100,firstEditMs:300,explorationMs:200,implementationMs:durationMs-600,verificationMs:100,correctionMs:0,tailMs:100}
    return {host:'codex',task,iteration:1,requestedModel:model,qualityOnly:true,modelVerified:true,
      complete:true,pass:true,fingerprint,rows:[{variant:'quality',model,durationMs,scores,
        writerTokens,telemetry,candidateHash,submissions:[{attempt:1,candidateHash,approved:true,scores:structuredClone(scores)}],
        evidence:true,blind:{architecture:4,simplicity:4,tests:4},stops:[stop]}]}
  }))
}

test('performance gate rejects faster but incomplete, unverified or degraded runs', () => {
  const reference = panel(210000), current = panel(120000)
  const good = performanceReport(current,reference)
  assert.equal(good.pass,true)
  assert.equal(good.summary.completedOnly.killed,74)
  assert.equal(good.summary.completedOnly.passed,498)
  assert.equal(good.meanOutsideStopMs,119900)
  assert.equal(good.meanWriterTokens,240000)
  assert.equal(good.firstApprovals,8)
  assert.equal(good.summary.firstPass.killed,74)
  assert.equal(good.requiredFirstApprovals,7)
  assert.equal(good.pairs[0].deltaWriterTokens,-180000)
  assert.equal(good.meanTelemetry.cachedInputTokens,null)
  assert.equal(good.tokenEfficiency[0].tokensPerApproval,240000)
  assert.equal(good.tokenEfficiency[1].approved,4)
  assert.throws(()=>performanceReport(current,[...reference,reference[0]]),/Duplicate reference/)
  assert.throws(()=>performanceReport(current,reference.map(g=>({...g,version:'another'}))),/incompatible/)
  assert.throws(()=>performanceReport(current,reference.map(g=>({...g,modelVerified:false}))),/incompatible/)
  assert.equal(performanceReport(current.slice(1),reference).pass,false)
  for (const damage of [
    r=>delete r.telemetry, r=>delete r.telemetry.inputTokens, r=>r.telemetry.firstEditMs++,
    r=>r.telemetry.tailMs++, r=>r.writerTokens++,r=>delete r.submissions,
    r=>r.submissions[0].scores.surviving.push('initial'),r=>r.submissions[0].candidateHash='b'.repeat(64),
    r=>r.scores.surviving.push('missed'), r=>r.scores.failures.push('regression'),
    r=>r.blind.architecture--, r=>delete r.blind, r=>r.durationMs=300000,
    r=>r.stops[0].reviewId='t', r=>r.stops[0].gap=true,
    r=>r.stops[0].cache={mode:'tests',anti:'old',quality:'old',reused:1},
    r=>r.stops[0].effectiveness.status='pending', r=>r.stops[0].effectiveness.mutationRun='not run',
    r=>r.error='timeout',r=>r.evidence=false,r=>r.model='other',
  ]) {
    const failed = structuredClone(current)
    damage(failed[0].rows[0])
    assert.equal(performanceReport(failed,reference).pass,false,String(damage))
  }
  current[0].fingerprint='other'
  assert.throws(()=>performanceReport(current,reference),/incompatible|Mismatched/)
})

test('live panel checks writer token limits, independent first submissions and the approval ratio', () => {
  const reference = panel(210000), current = panel(120000)
  const check = () => performanceReport(current, reference)
  for (let i=0; i<3; i++) {
    const row = current[i].rows[0]
    const first = structuredClone(row.stops[0])
    Object.assign(first,{approved:false,decision:'block',reviewId:'r1',qualityReviewId:'q1'})
    Object.assign(first.effectiveness,{status:'blocked',challenges:{gap:1},reviewId:'t1'})
    row.stops.unshift(first)
    row.submissions[0].attempt = 2
    row.submissions.unshift({...row.submissions[0],attempt:1,approved:false,candidateHash:'d'.repeat(64)})
    row.telemetry.firstPassApproval = false
    row.telemetry.implementationMs -= 200
    row.telemetry.correctionMs = 100
    assert.equal(check().pass, i < 1)
  }
  assert.equal(check().checks.firstApproval,false)
  const row = current[0].rows[0]
  row.submissions[0].scores = {...row.scores,surviving:['isolated']}
  assert.equal(check().summary.firstPass.killed,73)
  assert.equal(check().summary.completedOnly.killed,74)
  assert.equal(check().checks.initialObjective,false)
  assert.equal(check().checks.objective,true)
  row.writerTokens += 500000
  row.telemetry.inputTokens += 500000
  assert.equal(check().checks.telemetry,true)
  assert.equal(check().checks.tokens,false)
  assert.equal(performanceReport(panel(120000),panel(119000)).checks.tokens,false)
})

test('an incremental anti-slop finding retains only the original production receipts and test obligations', async () => {
  const adapter = JSON.stringify(node(`
    const {reviewId,changes,dimensions,mutations,recheck} = JSON.parse(require('node:fs').readFileSync(0))
    const r = {reviewId,reviewed:changes.map(c=>c.id),findings:[]}
    if (dimensions) r.assessments = Object.fromEntries(dimensions.map(d=>[d,'pass']))
    else if (mutations) {
      const covered = Boolean(recheck.length)
      r.challenges = [{id:'1',invariant:'limit',fault:'strict',example:'5',verdict:covered?'covered':'gap',recheck:recheck[0]?.key}]
      if (!covered) r.findings = [{id:'1',reason:'test equality',evidence:'>='}]
    } else if (changes.some(c=>c.text.includes('redundant'))) r.findings = [{id:'2',reason:'redundant'}]
    console.log(JSON.stringify(r))
  `))
  const commands = {antiSlop:adapter,quality:adapter,effectiveness:adapter}
  const run = async (text,previous,source=code) => {
    const evidence = {}
    const state = {hash:text,files:new Map([['lib.js',source.text],['lib.test.js',text]])}
    const batch = await reviewBatch({settings,commands,context,checks:{verification:'passed'},
      chunks:[source,{...example,text}],state,previous,evidence,fresh:()=>{},timeout:5000})
    return {...batch,evidence}
  }
  const initial = await run('eligible(6)')
  assert.equal(initial.tests.passed,false)
  const second = await run('eligible(5) // redundant',initial.cache)
  assert.equal(second.evidence.cache.mode,'tests')
  assert.equal(second.inspection.findings.length,1)
  assert.ok(second.tests.passed)
  assert.equal(second.cache.anti,initial.inspection.reviewId)
  assert.equal(second.cache.quality,initial.assessment.reviewId)
  assert.deepEqual(second.cache.followup,initial.cache.followup)
  const final = await run('eligible(5)',second.cache)
  assert.equal(final.evidence.cache.mode,'tests')
  assert.equal(final.evidence.effectiveness.rechecking,1)
  assert.equal(final.findings.length,0)
  assert.equal(final.cache,undefined)
  const changed = await run('eligible(7)',second.cache,{...code,text:'const eligible = n => n >= 7'})
  assert.equal(changed.evidence.cache.mode,'full')
  assert.equal(changed.evidence.effectiveness.rechecking,0)
})

test('the metered gate checks every stage and rejects a lower writer bill hiding higher review usage',()=>{
  const sample = (duration,arm,stage) => panel(duration).map(g=>{
    g.profile={experiment:arm}
    const r=g.rows[0]
    r.stops[0].reviewTokens={antiSlop:stage,quality:stage,effectiveness:stage}
    r.reviewerTokens=stage*3
    r.deliveryTokens=r.writerTokens+r.reviewerTokens
    r.judgeTokens=100
    r.totalTokens=r.deliveryTokens+100
    return g
  })
  const reference=sample(160000,'A',10000)
  const improved=sample(125000,'D',9000)
  assert.equal(performanceReport(improved,reference).pass,true)
  const costly=performanceReport(sample(125000,'D',60000),reference)
  assert.ok(costly.checks.tokens)
  assert.equal(costly.checks.totalBudget,false)
  delete improved[0].rows[0].stops[0].reviewTokens.antiSlop
  assert.equal(performanceReport(improved,reference).checks.accounting,false)
  improved[0].profile.experiment='B'
  assert.throws(()=>performanceReport(improved,reference),/Separate experiment/)
})
