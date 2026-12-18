import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { project } from './helpers.mjs'
import { planValidation, techniques } from '../scripts/runtime/validation.mjs'
import { runValidators, validationPolicy } from '../scripts/runtime/validators.mjs'

const policy = (adapters, ms = 30000) => validationPolicy({
  RELAY_VALIDATORS:JSON.stringify(adapters), RELAY_VALIDATION_BUDGET_MS:String(ms),
})
const context = {goal:'build a transfer',principles:[],tooling:['vitest.config.ts']}
const chunks = [{id:'1',kind:'edit',path:'app.js',text:'export const own = true'}]
const fake = (body = '') => ({argv:[process.execPath,'-e',`
  const fs = require('node:fs')
  const input = fs.readFileSync(0,'utf8')
  if(fs.readdirSync('.').length || input.includes('PRIVATE') || process.env.RELAY_VALIDATORS) process.exit(2)
  const {runId,technique,changes} = JSON.parse(input)
  const result = {runId,technique,reviewed:changes.map(c=>c.id),status:'passed',
    evidence:{scope:'PRIVATE', result:'ok', cases:2, property:'balance'}}
  ${body}
  console.log(JSON.stringify(result))
`]})

test('the preview uses task, stack and surface without reading local source as a change', t => {
  const {write,run,dir} = project(t)
  write('app.ts','// PRIVATE transfer auth migration')
  write('vitest.config.ts','throw Error("not a command")')
  write('package.json','{"scripts":{"test":"touch ran"}}')
  const preview = task => run('validation','--task',task,'--file','app.ts')
  const result = preview('Implemente transferência de saldo')
  assert.equal(result.kind,'validation-plan')
  assert.equal(result.strategy,'critical')
  assert.deepEqual(result.languages,['TypeScript'])
  assert.deepEqual(result.frameworks,['vitest'])
  assert.deepEqual(result.invariants,['conservation-of-balance','non-negative-balance','atomic-transfer','idempotency'])
  assert.ok(result.principles.includes('architecture/single-ownership'))
  assert.ok(result.validation.before.includes('intent-verification'))
  assert.ok(result.validation.after.includes('adversarial-review'))
  assert.ok(result.validation.advanced.includes('smt-solving'))
  assert.ok(result.adapters.every(a=>a.status==='unavailable'))
  assert.equal(preview('update button color').strategy,'minimal')
  assert.equal(preview('build CRUD').strategy,'standard')
  assert.equal(preview('refactor a parser').strategy,'advanced')
  const readOnly = preview('review the payment patch')
  assert.equal(readOnly.readOnly,true)
  assert.deepEqual(readOnly.adapters,[])
  assert.ok(!readOnly.validation.after.includes('anti-slop'))
  assert.throws(()=>run('validation','--task','build','--file','../app.ts'))
  assert.equal(existsSync(join(dir,'ran')),false)
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|app.ts/)
})

test('attributed changes raise risk, while docs and goal-like text cannot request a proof', () => {
  const plan = goal => planValidation({...context,goal},[
    {path:'app.js',text:'replica.commit(event) // formal verification'},
    {path:'docs.md',text:'payment'}
  ])
  const result = plan('fix UI')
  assert.equal(result.strategy,'critical')
  assert.deepEqual(result.validation.advanced,['model-checking'])
  assert.ok(result.validation.during.includes('fuzz-testing'))
  assert.equal(result.files,1)
  assert.ok(plan('verificação formal').validation.advanced.includes('formal-verification'))
  const complex = planValidation({...context,goal:'fix'},Array.from({length:5},(_,i)=>({path:i+'.js'})))
  assert.equal(complex.strategy,'advanced')
})

test('reserve budget for required tools and check the affected language and framework', () => {
  const adapter = fake()
  const p = policy({
    'smt-solving':{...adapter,required:true,costMs:5000},
    'property-based-testing':{...adapter,frameworks:['vitest'],languages:['JavaScript']},
    'differential-testing':{...adapter,languages:['Python']},
    'metamorphic-testing':{...adapter,frameworks:['jest']},
  },6000)
  const plan = planValidation(context,chunks,p)
  assert.deepEqual(plan.adapters.map(a=>a.status),['planned','over-budget','incompatible','incompatible'])
  assert.equal(plan.estimatedMs,5000)
  assert.doesNotMatch(JSON.stringify(plan),/PRIVATE|argv/)
  assert.ok(planValidation({...context,goal:'layout'},chunks,p).validation.advanced.includes('smt-solving'))
})

test('invalid operator settings fail closed', () => {
  for (const value of ['[]','bad','{"__proto__":{}}','{"anti-slop":{"argv":["yes"]}}',
    '{"smt-solving":{"argv":"bad"}}','{"fuzz-testing":{"required":"true"}}','{"static-analysis":{"costMs":0}}']) {
    assert.throws(()=>validationPolicy({RELAY_VALIDATORS:value}))
  }
  assert.throws(()=>validationPolicy({RELAY_VALIDATION_BUDGET_MS:'-1'}))
})

test('validation cannot be bypassed by a read-only verb once a code edit exists', () => {
  const p = policy({'formal-verification':{required:true}})
  const result = planValidation({...context,goal:'review'},chunks,p)
  assert.equal(result.readOnly,false)
  assert.deepEqual(result.adapters,[{technique:'formal-verification',required:true,status:'unavailable'}])
})

test('an explicit operator policy can schedule every adapter without replacing the built-in checks', async () => {
  const all = Object.fromEntries(Object.keys(techniques).map(name=>[name,{...fake(),required:true}]))
  const {error,results} = await execute(all)
  assert.equal(error,undefined)
  assert.equal(results.length,Object.keys(techniques).length)
  assert.ok(results.every(r=>r.status==='passed'))
  const plan = planValidation(context,chunks,policy(all))
  assert.ok(plan.validation.after.includes('anti-slop'))
  assert.ok(plan.validation.after.includes('mutation-testing'))
  assert.ok(plan.validation.after.includes('test-effectiveness'))
})

async function execute(adapters, ms) {
  const p = policy(adapters,ms)
  const plan = planValidation(context,chunks,p)
  const evidence = {}
  let error
  try {
    await runValidators({chunks:[...chunks,{path:'secret.md',text:'PRIVATE'}],plan,policy:p,timeout:5000,
      parallel:true,evidence,fresh:()=>{}})
  } catch (failure) { error = failure.message }
  assert.doesNotMatch(JSON.stringify({evidence,error}),/PRIVATE|argv/)
  return {error,results:plan.adapters}
}

test('checks are separate, limited to the candidate and distinguish an optional unknown', async () => {
  const {error,results} = await execute({
    'property-based-testing':fake(),
    'smt-solving':fake("result.status='unknown'"),
  })
  assert.equal(error,undefined)
  assert.deepEqual(results.map(a=>a.status),['passed','unavailable','unavailable','unknown'])
  assert.equal(results[0].cases,2)
  assert.match(results[0].evidenceHash,/^[a-f0-9]{64}$/)
})

for (const [name,adapter,status] of [
  ['required tool missing',{required:true},'unavailable'],
  ['incompatible',{...fake(),languages:['Go'],required:true},'incompatible'],
  ['over budget',{...fake(),required:true,costMs:2000},'over-budget'],
  ['timeout',{...fake('setTimeout(()=>{},5000)'),costMs:1},'error'],
  ['invalid stdout',fake("console.log('PRIVATE')"),'error'],
  ['stale response',fake('result.runId="old"'),'error'],
  ['foreign fragment',fake('result.reviewed=["2"]'),'error'],
  ['missing coverage',fake('result.reviewed=[]'),'error'],
  ['different technique',fake('result.technique="other"'),'error'],
  ['missing property',fake('delete result.evidence.property'),'error'],
  ['unknown required',{...fake("result.status='unknown'"),required:true},'unknown'],
  ['detected failure',fake("result.status='failed'"),'failed'],
]) {
  test('blocks validation on ' + name, async () => {
    const {error,results} = await execute({'smt-solving':adapter}, name==='timeout' || name==='over budget' ? 100 : 5000)
    assert.match(error,/Validation blocked/)
    assert.equal(results.find(a=>a.technique==='smt-solving').status,status)
  })
}
