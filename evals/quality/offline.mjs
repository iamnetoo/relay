import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { project } from '../../tests/helpers.mjs'
import { bundle, install } from '../../scripts/lib/bundle.mjs'
import { qualityReview } from '../../scripts/runtime/quality.mjs'
import { evaluate, examples, rules } from './fixture.mjs'

const node = script => [process.execPath, '-e', script]
const reviewer = (extra = '') => node(`
  const fs = require('node:fs')
  const request = JSON.parse(fs.readFileSync(0))
  const {reviewId, changes, dimensions} = request
  if(process.env.LOG) fs.appendFileSync(process.env.LOG, JSON.stringify(request)+'\\n')
  const response = {reviewId, reviewed:changes.map(c => c.id), findings:[]}
  if(request.mutations) response.challenges = [{ id:changes[0].id, invariant:'safe delivery',
    fault:'duplicate save', example:'same event twice', verdict:'covered' }]
  if(dimensions) {
    response.assessments = Object.fromEntries(dimensions.map(d => [d,'pass']))
    ${extra}
  }
  console.log(JSON.stringify(response))
`)
const bad = 'export const retry = async job => save(job)\n'
const good = 'export const retry = async job => saveOnce(job.id, job)\n'
const check = reviewer(`
  const edit = changes.find(c => c.text.includes('save(job)'))
  if(edit) {
    response.assessments.reliability='fail'
    response.findings=[{id:edit.id,dimension:'reliability',reason:'Repeat delivery duplicates a write',evidence:'save(job)'}]
  }
`)

function client(t, host) {
  const fixture = project(t)
  const dir = realpathSync(fixture.dir)
  const temp = mkdtempSync(join(tmpdir(), 'relay-proof-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const log = join(temp, 'requests')
  const checks = join(temp, 'checks')
  const { write, commit } = fixture
  write('src/retry.mjs', 'export const existing = 1\n')
  write('src/storage.mjs', 'export function saveOnce(id, job) { return store(id, job) }\n')
  write('tests/retry.test.mjs', "test('abort before write', () => {})\n")
  write('architecture.md', '# All changes use a durable key\n')
  write('.env', 'PRIVATE_TOKEN=example')
  commit('committed rules')
  write('src/storage.mjs', 'export function LOCAL_PRIVATE() {}\n')
  const before = 'export const existing = 1\n// USER_LOCAL\nexport const local = n => n >= 99\n'
  write('src/retry.mjs', before)
  install(bundle(host), dir)
  const env = { PATH: process.env.PATH, TMPDIR: temp, LOG: log, CHECKS: checks,
    RELAY_HOOK_REVIEWER: JSON.stringify(check),
    RELAY_QUALITY_VERIFY: JSON.stringify(node("require('fs').appendFileSync(process.env.CHECKS,'v')")) }
  function send(hook_event_name, data = {}, extra = {}) {
    const input = JSON.stringify({ session_id:'quality', cwd:dir, hook_event_name, ...data })
    return JSON.parse(execFileSync(process.execPath, ['.relay/core/scripts/hooks/entry.mjs', host],
      { cwd: dir, input, env: { ...env, ...extra }, encoding:'utf8' }))
  }
  const start = (task = 'build support for retry delivery') => send('UserPromptSubmit',
    { prompt: (host === 'codex' ? '$relay ' : '/relay ') + task })
  let count = 0
  function edit(text) {
    const old = readFileSync(join(dir, 'src/retry.mjs'), 'utf8')
    const content = before + text
    const patch = ['*** Begin Patch', '*** Update File: src/retry.mjs', '@@',
      ...old.trimEnd().split('\n').map(l => '-' + l), ...content.trimEnd().split('\n').map(l => '+' + l), '*** End Patch']
    const tool = host === 'codex' ? { tool_name:'apply_patch',tool_input:{command:patch.join('\n')} } :
      { tool_name:'Write',tool_input:{file_path:join(dir, 'src/retry.mjs'),content} }
    tool.tool_use_id = 'test-' + ++count
    const result = send('PreToolUse', tool)
    write('src/retry.mjs', content)
    send('PostToolUse', tool)
    return result
  }
  function assertions(strong) {
    const path = 'src/retry.test.mjs'
    const lines = ["import {within} from './retry.mjs'", "if (!within(10) || within(30)) process.exit(1)"]
    const patch = ['*** Begin Patch', '*** Add File: '+path,...lines.map(line => '+'+line),'*** End Patch']
    if (strong) {
      lines.push('if (!within(20)) process.exit(1)')
      patch.splice(1,3,'*** Update File: '+path,'@@',' '+lines[1],'+'+lines[2])
    }
    const content = lines.join('\n')+'\n'
    const tool = host === 'codex' ? {tool_name:'apply_patch',tool_input:{command:patch.join('\n')}} :
      {tool_name:'Write',tool_input:{file_path:join(dir,path),content}}
    tool.tool_use_id = 'test-' + ++count
    send('PreToolUse',tool)
    write(path,content)
    send('PostToolUse',tool)
  }
  const requests = () => readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  return { send, start, edit, assertions, requests, checks, log, dir }
}

for (const host of ['codex','claude']) {
  test(host + ' repetition hints are private, reset per prompt and cannot claim authorship', t => {
    const { start,send,edit,dir,checks,requests } = client(t,host)
    const trace = checks + '.jsonl'
    writeFileSync(trace,'',{mode:0o600,flag:'wx'})
    const env = { RELAY_HOOK_TRACE:trace }
    const name = host === 'claude' ? 'Read' : 'Bash'
    const tool_input = host === 'claude' ? {file_path:join(dir,'private-path.js')} : {command:'cat private-path.js'}
    const read = id => {
      const tool = {tool_name:name,tool_input,tool_use_id:id}
      const result = send('PreToolUse',tool,env)
      send('PostToolUse',tool,env)
      return result
    }
    start()
    assert.deepEqual(read('a'),{})
    assert.match(read('b').hookSpecificOutput.additionalContext,/read repeated/)
    assert.deepEqual(read('c'),{})
    assert.deepEqual(send('Stop',{},env),{})
    start()
    assert.deepEqual(read('d'),{})
    edit(good)
    assert.deepEqual(read('e'),{})
    assert.match(send('Stop',{},env).systemMessage,/quality review passed/)
    const raw = readFileSync(trace,'utf8')
    const events = raw.trim().split('\n').map(line=>JSON.parse(line))
    assert.equal(events.filter(e=>e.repeated).length,2)
    assert.ok(events.at(-1).contextHits > 0)
    assert.ok(events.every(e=>Number.isFinite(e.startedAt)))
    assert.doesNotMatch(raw,/private-path|USER_LOCAL|saveOnce|LOCAL_PRIVATE|cat /)
    assert.ok(requests().every(r=>r.changes.every(c=>c.text===good)))
  })

  test(host + ' challenges a surviving boundary mutation and verifies a stronger task test', t => {
    const {start,send,edit,assertions,requests,dir} = client(t,host)
    const tester = node(`
      const fs = require('node:fs')
      const request = JSON.parse(fs.readFileSync(0))
      fs.appendFileSync(process.env.LOG,JSON.stringify(request)+'\\n')
      const {reviewId, changes, mutations} = request
      const survivor = mutations.probes.find(p => p.outcome === 'survived')
      const id = changes.find(c => c.path === 'src/retry.mjs').id
      const challenges = [{id, invariant:'upper end included', fault:'strict test',example:'20 should be inside',
        verdict:survivor?'gap':'covered',probe:survivor?.probe,recheck:request.recheck[0]?.key}]
      const findings = survivor ? [{id,evidence:'<=',reason:'Check exactly 20'}] : []
      console.log(JSON.stringify({reviewId, reviewed:changes.map(c=>c.id), challenges,findings}))
    `)
    const env = {RELAY_TEST_REVIEWER:JSON.stringify(tester),
      RELAY_QUALITY_VERIFY:JSON.stringify([process.execPath,'src/retry.test.mjs'])}
    start('build inclusive bounds and tests')
    edit('export const within = n => n >= 10 && n <= 20\n')
    assertions(false)
    const source = readFileSync(join(dir,'src/retry.mjs'),'utf8')
    const rejected = send('Stop',{},env)
    assert.equal(rejected.decision,'block')
    assert.match(rejected.reason,/Check exactly 20/)
    assert.match(rejected.reason,/ownedTests":\["src\/retry.test.mjs"\]/)
    assert.match(rejected.reason,/verification":"passed"/)
    assert.doesNotMatch(rejected.reason,/USER_LOCAL|LOCAL_PRIVATE/)
    assert.equal(send('Stop',{},env).decision,'block')
    assert.equal(requests().length,3)
    assertions(true)
    assert.match(send('Stop',{},env).systemMessage,/rejected 3, survived 0/)
    const trials = requests().filter(r=>r.kind==='test-effectiveness')
    const after = requests().slice(3)
    assert.equal(after.length,3)
    assert.ok(after[0].changes.every(c => c.path === 'src/retry.test.mjs'))
    assert.ok(after[1].context.incremental)
    assert.ok(after[1].changes.every(c => c.path === 'src/retry.test.mjs'))
    assert.deepEqual(after[2].changes.map(c=>c.path),['src/retry.mjs','src/retry.test.mjs'])
    assert.equal(trials.length,2)
    assert.deepEqual(trials[0].recheck,[])
    assert.deepEqual(trials[1].recheck,[{key:'1',invariant:'upper end included',fault:'strict test',example:'20 should be inside'}])
    assert.notEqual(trials[0].reviewId,trials[1].reviewId)
    assert.deepEqual(trials[0].mutations.probes.map(p=>p.outcome),['rejected','rejected','survived'])
    assert.ok(trials.every(r=>r.mutations.probes.every(p=>r.changes.find(c=>c.id===p.id).path==='src/retry.mjs')))
    assert.doesNotMatch(JSON.stringify(trials),/USER_LOCAL|n >= 99|LOCAL_PRIVATE|saveOnce/)
    assert.equal(readFileSync(join(dir,'src/retry.mjs'),'utf8'),source)
    assert.deepEqual(send('Stop',{},env),{})
  })

  test(host + ' adapts before editing, blocks unsafe retry logic, and verifies corrected work twice', t => {
    const { send, start, edit, requests, checks, dir } = client(t, host)
    const initial = start().hookSpecificOutput.additionalContext
    assert.match(initial, /safe-repetition/)
    assert.match(initial, /saveOnce/)
    assert.doesNotMatch(initial, /LOCAL_PRIVATE|PRIVATE_TOKEN|USER_LOCAL|measure-before-optimizing/)
    const next = edit(bad).hookSpecificOutput.additionalContext
    assert.match(next, /design-for-callers/)
    const blocked = send('Stop')
    assert.equal(blocked.decision, 'block')
    assert.match(blocked.reason, /Repeat delivery/)
    assert.equal(readFileSync(checks,'utf8'), 'v')
    assert.equal(send('Stop').decision, 'block')
    assert.equal(requests().length, 2, 'identical rejected work cannot be resampled')
    edit(good)
    assert.match(send('Stop').systemMessage, /quality review passed/)
    assert.equal(readFileSync(checks,'utf8'), 'vvv')
    assert.deepEqual(send('Stop'), {})
    const inputs = requests()
    assert.equal(new Set(inputs.map(i => i.reviewId)).size, 5)
    assert.deepEqual(inputs.map(i => !!i.context), [false,true,false,true,false])
    assert.deepEqual(inputs.map(i => i.changes.map(c => c.text)), [[bad],[bad],[good],[good],[good]])
    assert.equal(inputs.at(-1).kind,'test-effectiveness')
    assert.doesNotMatch(JSON.stringify(inputs.at(-1)), /saveOnce\(id, job\)|USER_LOCAL|LOCAL_PRIVATE/)
    assert.match(inputs[1].context.goal,/retry delivery/)
    assert.ok(inputs[1].context.references.some(r => r.kind === 'test'))
    assert.doesNotMatch(JSON.stringify(inputs), /LOCAL_PRIVATE|PRIVATE_TOKEN|USER_LOCAL/)
    assert.match(readFileSync(join(dir,'src/retry.mjs'),'utf8'), /USER_LOCAL/)
    send('SessionEnd')
  })
}

test('syntax, operator checks and stale final verification cannot be self-attested', t => {
  const { send, start, edit, requests } = client(t,'claude')
  start()
  edit('const invalid =\n')
  assert.match(send('Stop').reason, /Syntax check failed/)
  edit(good)
  assert.match(send('Stop', {}, { RELAY_QUALITY_VERIFY: JSON.stringify(node('process.exit(3)')) }).reason, /verify failed/)
  const late = node("const fs=require('fs');if(fs.existsSync(process.env.CHECKS))process.exit(9);fs.writeFileSync(process.env.CHECKS,'first')")
  const result = send('Stop', {}, { RELAY_QUALITY_VERIFY: JSON.stringify(late) })
  assert.equal(result.continue, false)
  assert.match(result.stopReason, /verify failed/)
  assert.equal(requests().length, 3)
})

test('read-only tasks skip engineering advice and all reviewer calls', t => {
  const { send, start, log } = client(t,'codex')
  assert.deepEqual(start('review the patch'), {})
  assert.deepEqual(send('UserPromptSubmit', { prompt: '[$relay](/private/project/SKILL.md) review the patch' }), {})
  assert.deepEqual(send('Stop'), {})
  assert.throws(() => readFileSync(log), /ENOENT/)
})

test('Claude expansion retains bounded intent without disclosing credentials or claiming project checks', t => {
  const { start, send, edit, requests } = client(t, 'claude')
  start('build retry delivery\nsenha=PRIVATE\n```js\nconst PRIVATE=1\n```\n' + 'x'.repeat(2000))
  const expansion = send('UserPromptExpansion', { command_name: 'relay', expansion_type: 'slash_command' })
  assert.match(expansion.hookSpecificOutput.additionalContext, /safe-repetition/)
  edit(good)
  const result = send('Stop', {}, { RELAY_QUALITY_VERIFY: undefined, RELAY_TEST_CONTRACT:'Only once.\nsenha=PRIVATE\n'+'x'.repeat(2500) })
  assert.match(result.systemMessage, /Project checks not run/)
  const [anti, quality, tests] = requests()
  assert.equal(tests.mutations.status,'not run')
  assert.equal(tests.checks.contract.length,2400)
  assert.match(tests.checks.contract,/Only once/)
  assert.doesNotMatch(JSON.stringify(tests), /PRIVATE|USER_LOCAL/)
  assert.equal(quality.checks.contract,undefined)
  assert.ok(!anti.context)
  assert.equal(quality.checks.verification, 'not run')
  assert.equal(quality.context.goal.length, 1200)
  assert.match(quality.context.goal, /retry delivery/)
  assert.doesNotMatch(quality.context.goal, /PRIVATE/)
})

test('a concurrent change during quality inspection invalidates both reviews', t => {
  const { send, start, edit, dir } = client(t,'claude')
  start()
  edit(good)
  const race = reviewer("fs.appendFileSync(process.env.TARGET,'// USER')")
  const path = join(dir, 'src/retry.mjs')
  const result = send('Stop', {}, { RELAY_QUALITY_REVIEWER: JSON.stringify(race), TARGET:path })
  assert.match(result.reason, /changed during/)
  assert.ok(readFileSync(path, 'utf8').endsWith('// USER'))
})

for (const [name, code, error] of [
  ['old ID', 'response.reviewId="old"', /stale/],
  ['omitted check', 'delete response.assessments.testing', /Incomplete/],
  ['missing coverage', 'response.reviewed=[]', /coverage/],
  ['unsupported failure', 'response.assessments.testing="fail"', /Missing/],
  ['reference-only finding', 'response.assessments.architecture="fail";response.findings=[{id:"1",dimension:"architecture",reason:"bad",evidence:"old text"}]', /out-of-scope/],
  ['unowned fragment', 'response.assessments.testing="fail";response.findings=[{id:"outside",dimension:"testing",reason:"bad",evidence:"x"}]', /out-of-scope/],
]) {
  test('quality rejects ' + name, async () => {
    await assert.rejects(() => qualityReview([{ id:'1',text:'x' }], {}, {}, reviewer(code), 3000), error)
  })
}

test('unknown correctness remains inconclusive', async () => {
  const result = await qualityReview([{ id:'1',text:'x' }], {}, {}, reviewer('response.assessments.correctness="unknown"'), 3000)
  assert.equal(result.passed, false)
  assert.deepEqual(result.unknown, ['correctness'])
})

test('comparison distinguishes functional correctness, regressions, ownership, duplication and test strength', () => {
  const final = { when:'isFinal', action:'keep' }
  const tests = [...examples, ...['completed','cancelled'].map(state => ({state,current:1,incoming:2,expect:'keep'}))]
  assert.ok(evaluate([final, ...rules], tests).pass)
  assert.equal(evaluate([final, ...rules], examples).mutationScore, 0)
  assert.equal(evaluate([final, final, ...rules], tests).duplicateRules, 1)
  assert.equal(evaluate([final, rules[1]], tests).regressions, 2)
  const split = evaluate([{when:'completed',action:'keep'}, {when:'cancelled',action:'keep'}, ...rules], tests)
  assert.equal(split.correctness, 1)
  assert.equal(split.architecture, false)
  assert.equal(split.pass, false)
})

for (const host of ['claude','codex']) {
  test(host + ' re-plans a transfer, blocks a real property failure and accepts corrected task edits', t => {
    const {start,send,edit,requests,checks,log,dir} = client(t,host)
    const trace = checks + '.jsonl'
    writeFileSync(trace,'',{mode:0o600,flag:'wx'})
    const target = 'src/retry.mjs'
    const adapter = new URL('../fixtures/transfer-properties.mjs',import.meta.url)
    const property = {argv:[process.execPath,fileURLToPath(adapter),target],workspace:true,languages:['JavaScript']}
    const env = {RELAY_HOOK_TRACE:trace,RELAY_VALIDATORS:JSON.stringify({
      'property-based-testing':property,
      'smt-solving':{argv:node(`
        const fs = require('node:fs')
        const raw = fs.readFileSync(0,'utf8')
        const {runId,technique,changes} = JSON.parse(raw)
        if(fs.readdirSync('.').length || /USER_LOCAL|LOCAL_PRIVATE|existing/.test(raw)) process.exit(1)
        console.log(JSON.stringify({runId,technique,reviewed:changes.map(c=>c.id),status:'unknown'}))
      `)}
    })}
    assert.match(start('build a helper').hookSpecificOutput.additionalContext,/Validation plan \(standard\)/)
    const correct = 'export const transfer = (a,b,n) => [a-n,b+n]\n'
    const faulty = correct.replace('b+n','b+n-1')
    assert.match(edit(faulty).hookSpecificOutput.additionalContext,/critical.*atomic-transfer/)
    const rejection = send('Stop',{},env)
    assert.equal(rejection.decision,'block')
    assert.match(rejection.reason,/property-based-testing failed/)
    assert.throws(()=>readFileSync(log),/ENOENT/)
    edit(correct)
    const approval = send('Stop',{},env)
    assert.match(approval.systemMessage,/property-based-testing passed/)
    assert.match(approval.systemMessage,/smt-solving unknown/)
    assert.deepEqual(requests()[1].checks.candidateInvariants,
      ['conservation-of-balance','non-negative-balance','atomic-transfer','idempotency','safe-repetition'])
    const raw = readFileSync(trace,'utf8')
    const events = raw.trim().split('\n').map(line=>JSON.parse(line))
    assert.deepEqual(events.map(e=>e.validation.adapters[0].cases),[1,528])
    assert.doesNotMatch(raw,/USER_LOCAL|LOCAL_PRIVATE|retry.mjs|b\+n|argv|Integer source/)
    assert.match(readFileSync(join(dir,target),'utf8'),/USER_LOCAL/)
    const required = {RELAY_VALIDATORS:JSON.stringify({'formal-verification':{required:true}})}
    assert.match(send('Stop',{},required).reason,/formal-verification unavailable/)
    assert.equal(requests().length,3)
  })

  test(host + ' skips the adapter on concurrent changes and read-only tasks', t => {
    const {start,send,edit,checks,dir} = client(t,host)
    const env = {RELAY_VALIDATORS:JSON.stringify({'static-analysis':{
      argv:node("require('fs').writeFileSync(process.env.CHECKS,'unexpected')"),required:true}})}
    assert.deepEqual(start('validation plan for a transfer'),{})
    assert.deepEqual(send('Stop',{},env),{})
    start('build a transfer')
    edit(good)
    const path = join(dir,'src/retry.mjs')
    writeFileSync(path,readFileSync(path,'utf8')+'// concurrent\n')
    assert.match(send('Stop',{},env).reason,/Concurrent edits/)
    assert.throws(()=>readFileSync(checks),/ENOENT/)
  })
}
