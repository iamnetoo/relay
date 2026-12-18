import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { project } from './helpers.mjs'
import { run } from '../scripts/runtime/run.mjs'
import { digest } from '../scripts/runtime/workspace.mjs'
import { bundle, install, root } from '../scripts/lib/bundle.mjs'

const node = source => JSON.stringify([process.execPath, '-e', source])
const writer = node("require('fs').appendFileSync('main.js', 'const b = 2\\n')")
const verify = JSON.stringify([process.execPath, '--check', 'main.js'])
const review = (body = '') => node(`
  const fs = require('node:fs')
  const {reviewId, changes} = JSON.parse(fs.readFileSync(0, 'utf8'))
  const report = {reviewId, reviewed: changes.map(c => c.id), findings: []}
  ${body}
  console.log(JSON.stringify(report))
`)
const accept = review()
async function invoke(t, dir, opts = {}) {
  const args = ['--project', dir, '--writer', opts.writer ?? writer, '--reviewer', opts.reviewer ?? accept,
    '--verify', opts.verify ?? verify, ...(opts.args ?? [])]
  const result = await run(args)
  if (result.patch) t.after(() => rmSync(dirname(result.patch), { recursive: true, force: true }))
  return result
}

test('isolates dirty, staged and untracked text, including two changes on one line', async t => {
  const { dir, write, git, commit } = project(t)
  write('main.js', 'const old = 0\n')
  commit('initial')
  write('main.js', '// staged-private\nconst old = 0\n')
  git('add', 'main.js')
  const index = git('rev-parse', ':main.js')
  const source = '// staged-private\nconst old = "αPRIVATE🙂"\n'
  write('main.js', source)
  write('other.js', '// untouched-secret\n')
  write('note.js', '// private-new\n')
  const output = await invoke(t, dir, {
    writer: node(`const fs=require('fs')
      fs.writeFileSync('main.js',fs.readFileSync('main.js','utf8').replace('αPRIVATE🙂','oneαPRIVATE🙂two'))
      fs.appendFileSync('note.js','// task\\n')
      fs.writeFileSync('created.js','// new file\\n')`),
    reviewer: review(`
      const assert = require('node:assert/strict')
      assert.deepEqual(fs.readdirSync('.'), [])
      assert.deepEqual(changes.map(c => c.text), ['// new file\\n','one','two','// task\\n'])
      assert.ok(!JSON.stringify(changes).match(/private|untouched|staged/i))
    `),
    args: ['--apply'],
  })
  assert.equal(output.status, 'passed', output.error)
  assert.equal(output.patchHash, digest(readFileSync(output.patch)))
  assert.equal(git('rev-parse', ':main.js'), index)
  assert.equal(readFileSync(join(dir, 'main.js'), 'utf8'), source.replace('αPRIVATE🙂', 'oneαPRIVATE🙂two'))
  assert.equal(readFileSync(join(dir, 'note.js'), 'utf8'), '// private-new\n// task\n')
  assert.equal(readFileSync(join(dir, 'other.js'), 'utf8'), '// untouched-secret\n')
})

test('rechecks both gates for a cleaned patch and leaves the source alone by default', async t => {
  const { dir, write } = project(t)
  write('main.js', 'const a = 1\n')
  const result = await invoke(t, dir, {
    reviewer: review(`
      if(changes[0].text.includes('b = 2')) report.findings.push({id: '1', reason:'test', replacement:'const b = 3\\n'})
    `),
  })
  assert.equal(result.status, 'passed', result.error)
  assert.deepEqual(result.rounds.map(r => r.inspection), ['changes-requested', 'passed'])
  assert.ok(result.rounds.every(r => r.verification === 'passed'))
  assert.notEqual(result.rounds[0].reviewId, result.rounds[1].reviewId)
  assert.notEqual(result.rounds[0].hash, result.rounds[1].hash)
  assert.equal(result.changesetHash, result.rounds[1].hash)
  assert.match(readFileSync(result.patch, 'utf8'), /const b = 3/)
  assert.equal(readFileSync(join(dir, 'main.js'), 'utf8'), 'const a = 1\n')
})

for (const [scenario, options, message] of [
  ['writer self-approval with missing inspector', { writer: node("console.log('passed')"), reviewer: '' }, /--reviewer/],
  ['failed reviewer', { reviewer: node('process.exit(1)') }, /reviewer failed/],
  ['plain text self-report', { reviewer: node("console.log('passed')") }, /Invalid reviewer JSON/],
  ['replayed evidence', { reviewer: review('report.reviewId="old"') }, /stale inspection/],
  ['skipped fragment', { reviewer: review('report.reviewed=[]') }, /Incomplete inspection/],
  ['change outside the scope', { reviewer: review("report.findings=[{id:'other',reason:'x',replacement:''}]") }, /out-of-scope/],
  ['arbitrary path in fix', { reviewer: review("report.findings=[{id:'1',path:'other.js',reason:'x',replacement:''}]") }, /out-of-scope/],
  ['unresolved finding', { reviewer: review("report.findings=[{id:'1',reason:'needs review'}]") }, /Unresolved/],
  ['regression introduced by cleanup', { reviewer: review("report.findings=[{id:'1',reason:'test',replacement:'const = broken'}]") }, /verify failed/],
  ['nonconverging fixes', { reviewer: review("report.findings=[{id:'1',reason:'test',replacement:changes[0].text+' '}]"), args: ['--rounds', '1'] }, /limit reached/],
  ['test modifies candidate', { verify: node("require('fs').appendFileSync('main.js','tamper')") }, /Stale/],
  ['failed tests', { verify: node('process.exit(1)') }, /verify failed/],
  ['writer escapes declared file set', { writer: node("require('fs').writeFileSync('other.js','x')"), args: ['--file','main.js'] }, /allowed file/],
  ['binary changes', { writer: node("require('fs').writeFileSync('main.js',Buffer.from([0]))") }, /binary/],
]) {
  test('blocks ' + scenario, async t => {
    const { dir, write } = project(t)
    write('main.js', 'const a = 1\n')
    const result = await invoke(t, dir, { ...options, args: [...(options.args || []), '--apply'] })
    assert.equal(result.status, 'blocked')
    assert.match(result.error, message)
    assert.equal(result.patch, undefined)
    assert.equal(readFileSync(join(dir, 'main.js'), 'utf8'), 'const a = 1\n')
  })
}

test('concurrent edit invalidates approval without overwriting the user', async t => {
  const { dir, write } = project(t)
  write('main.js', 'const a = 1\n')
  const file = join(dir, 'main.js')
  const result = await invoke(t, dir, { args: ['--apply'],
    reviewer: review("fs.writeFileSync(" + JSON.stringify(file) + ",'concurrent')") })
  assert.equal(result.status, 'blocked')
  assert.match(result.error, /Stale/)
  assert.equal(readFileSync(file, 'utf8'), 'concurrent')
})

test('unchanged task invokes neither gate and delivers no patch', async t => {
  const { dir, write } = project(t)
  write('main.js', 'const a = 1')
  const result = await invoke(t, dir, { writer: node("console.log('done')"),
    verify: node('process.exit(1)'), reviewer: node('process.exit(1)') })
  assert.equal(result.status, 'unchanged')
  assert.deepEqual(result.rounds, [])
  assert.ok(!result.patch)
})

test('deletion and rename emit metadata only', async t => {
  const { dir, write } = project(t)
  write('main.js', 'const a = 1')
  write('old.js', 'private\n')
  write('removed.js', 'other\n')
  const result = await invoke(t, dir, {
    writer: node("const fs=require('fs'); fs.renameSync('old.js','renamed.js');fs.unlinkSync('removed.js')"),
    reviewer: review(`
      if (changes.length!==2 || changes.some(c=>c.text) || !changes.some(c=>c.kind==='rename')) process.exit(1)
    `),
    args: ['--apply'],
  })
  assert.equal(result.status, 'passed', result.error)
  assert.equal(readFileSync(join(dir, 'renamed.js'), 'utf8'), 'private\n')
  assert.equal(existsSync(join(dir, 'removed.js')), false)
})

test('refuses symlinks, parent traversal and sensitive files before the writer starts', async t => {
  const { dir, write } = project(t)
  write('main.js', '')
  symlinkSync('main.js', join(dir, 'alias.js'))
  for (const path of ['alias.js', '../main.js', '.env', 'src/.git/config']) {
    const result = await invoke(t, dir, {args: ['--file', path]})
    assert.equal(result.status, 'blocked')
    assert.match(result.error, /Symlink|Unsupported/)
  }
})

test('installed CLI enforces the same gate and returns a failing exit status', async t => {
  const { dir, write } = project(t)
  install(bundle('all'), dir)
  write('main.js', 'const a = 1\n')
  const args = ['.relay/core/scripts/relay.mjs', 'run', '--file', 'main.js', '--writer', writer,
    '--verify', verify, '--reviewer']
  const failure = spawnSync(process.execPath, [...args, node('process.exit(1)')], {cwd:dir})
  assert.equal(failure.status, 1)
  assert.equal(JSON.parse(failure.stdout).status, 'blocked')
  const result = JSON.parse(execFileSync(process.execPath, [...args, accept], {cwd:dir}))
  t.after(() => rmSync(dirname(result.patch), { recursive: true, force: true }))
  assert.equal(result.status, 'passed', result.error)
})

test('a custom quality reviewer can veto delivery without access to excluded files', async t => {
  const { dir, write, commit } = project(t)
  write('main.js', 'const a = 1\n')
  write('extra.js', 'export const excluded = 1\n')
  commit('example')
  const assess = node(`
    const input = require('fs').readFileSync(0, 'utf8')
    if (input.includes('const excluded') || input.includes('extra.js')) process.exit(1)
    const {reviewId, changes, dimensions} = JSON.parse(input)
    const assessments = Object.fromEntries(dimensions.map(d => [d, 'pass']))
    assessments.testing = 'fail'
    const id = changes[0].id
    const findings = [{id,dimension:'testing',reason:'No regression coverage',evidence:'const b'}]
    console.log(JSON.stringify({reviewId, reviewed:[id], assessments, findings}))
  `)
  const result = await invoke(t, dir, { args: ['--apply', '--file', 'main.js', '--task', 'test change',
    '--quality-reviewer', assess] })
  assert.equal(result.status, 'blocked')
  assert.equal(result.rounds[0].inspection, 'passed')
  assert.equal(result.unresolved[0].dimension, 'testing')
  assert.ok(!result.patch)
  assert.equal(readFileSync(join(dir, 'main.js'), 'utf8'), 'const a = 1\n')
})

const passQuality = node(`
    const {reviewId,changes,dimensions} = JSON.parse(require('fs').readFileSync(0))
    const assessments = Object.fromEntries(dimensions.map(d=>[d,'pass']))
    console.log(JSON.stringify({reviewId,reviewed:changes.map(c=>c.id),assessments,findings:[]}))
`)

test('documentation skips test review and disabled probes retain semantic review', async t => {
  const { dir, write } = project(t)
  write('main.js', 'const a = 1\n')
  const args = ['--task','change','--quality-reviewer',passQuality,'--test-reviewer']
  const docs = await invoke(t,dir,{writer:node("require('fs').writeFileSync('README.md','notes')"),
    args:[...args,node('process.exit(1)')]})
  assert.equal(docs.status,'passed',docs.error)
  assert.equal(docs.rounds[0].effectiveness,undefined)
  const tester = node(`
    const {reviewId,changes,mutations} = JSON.parse(require('fs').readFileSync(0))
    if(mutations.status!=='not run' || changes.length!==1 || changes[0].path!=='main.js') process.exit(3)
    const id = changes[0].id
    const challenges = [{id,invariant:'inclusive',fault:'strict',example:'allows 5',verdict:'covered'}]
    console.log(JSON.stringify({reviewId,reviewed:[id],challenges,findings:[]}))
  `)
  const result = await invoke(t,dir,{writer:node(`const fs=require('fs')
    fs.writeFileSync('README.md','notes')
    fs.appendFileSync('main.js','const ok = x => x <= 5\\n')`),
    args:[...args,tester,'--no-mutations']})
  assert.equal(result.status,'passed',result.error)
  assert.equal(result.rounds[0].effectiveness.mutationRun,'not run')
  assert.equal(result.rounds[0].effectiveness.status,'passed')
})

test('test review vetoes a quality-approved change without touching user code', async t => {
  const { dir, write } = project(t)
  const before = 'const user = x => x >= 50\n'
  write('main.js', before)
  const tester = node(`
    const request = require('fs').readFileSync(0,'utf8')
    const {reviewId,changes,mutations} = JSON.parse(request)
    if(request.includes('user =') || mutations.probes.length!==1) process.exit(3)
    const id = changes[0].id
    const challenges = [{id,probe:'1',invariant:'inclusive',fault:'strict',example:'allows 5',verdict:'gap'}]
    const findings = [{id,evidence:'<=',reason:'Check 5'}]
    console.log(JSON.stringify({reviewId,reviewed:[id],challenges,findings}))
  `)
  const result = await invoke(t,dir,{writer:node("require('fs').appendFileSync('main.js','const fits = x => x <= 5\\n')"),
    args:['--apply','--task','add predicate','--quality-reviewer',passQuality,'--test-reviewer',tester]})
  assert.equal(result.status,'blocked')
  assert.equal(result.rounds[0].effectiveness.status,'blocked')
  assert.equal(result.rounds[0].effectiveness.survived,1)
  assert.equal(result.unresolved[0].reason,'Check 5')
  assert.ok(!result.patch)
  assert.equal(readFileSync(join(dir,'main.js'),'utf8'),before)
})

test('a syntactically valid cleanup that breaks behavior cannot ship', async t => {
  const { dir, write } = project(t)
  write('main.js', 'module.exports = 1\n')
  const result = await invoke(t, dir, {
    writer: node("require('fs').appendFileSync('main.js','module.exports += 1\\n')"),
    reviewer: review("report.findings=[{id:'1',reason:'mistake',replacement:'module.exports += 2\\n'}]"),
    verify: node("require('node:assert/strict').equal(require('./main.js'), 2)"),
    args: ['--apply'],
  })
  assert.equal(result.status, 'blocked')
  assert.deepEqual(result.rounds.map(r => r.verification), ['passed', 'failed'])
  assert.equal(readFileSync(join(dir, 'main.js'), 'utf8'), 'module.exports = 1\n')
})

test('anti-slop eval fails an inspector that approves everything', () => {
  const score = spawnSync(process.execPath, [join(root, 'evals/anti-slop.mjs'), '--reviewer', accept], {encoding:'utf8'})
  assert.equal(score.status, 1)
  const metrics = JSON.parse(score.stdout.trim().split('\n').at(-1))
  assert.equal(metrics.executionRate, 1)
  assert.equal(metrics.detectionRate, 0)
  assert.equal(metrics.resolutionRate, 0)
})

test('Codex and Claude subprocess adapters work in either role with offline CLI doubles',
  { skip: process.platform === 'win32' }, async t => {
    const { dir, write } = project(t)
    write('main.js', 'const a = 1\n')
    for (const name of ['codex', 'claude']) {
      write('bin/' + name, `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
const input = fs.readFileSync(0, 'utf8')
if (input.includes('Relay engineering context') && input.endsWith('write-test')) {
  if (!args.includes('workspace-write') && !args.includes('acceptEdits')) process.exit(2)
  fs.appendFileSync('main.js', 'const b = 2\\n')
} else {
  if (!args.includes('read-only') && !args.includes('dontAsk')) process.exit(3)
  const {reviewId, changes, dimensions, mutations} = JSON.parse(input)
  if (fs.existsSync('main.js') || changes[0].text !== 'const b = 2\\n') process.exit(4)
  const assessments = dimensions && Object.fromEntries(dimensions.map(d => [d, 'pass']))
  const challenges = mutations && [{id:'1',invariant:'value',fault:'wrong output',example:'wrong constant',verdict:'na'}]
  console.log(JSON.stringify({reviewId, reviewed: changes.map(c => c.id), findings: [], assessments, challenges}))
}`)
      chmodSync(join(dir, 'bin', name), 0o755)
    }
    for (const [writer, reviewer] of [['codex', 'claude'], ['claude', 'codex']]) {
      const output = execFileSync(process.execPath, [join(root, 'scripts/relay.mjs'), 'run',
        '--file', 'main.js', '--writer', writer, '--task', 'write-test', '--reviewer', reviewer, '--verify', verify],
      {cwd: dir, env: {...process.env, PATH: join(dir, 'bin') + delimiter + process.env.PATH}})
      const result = JSON.parse(output)
      t.after(() => rmSync(dirname(result.patch), {recursive:true, force:true}))
      assert.equal(result.status, 'passed')
      assert.ok(result.rounds[0].qualityReviewId)
      assert.notEqual(result.rounds[0].qualityReviewId, result.rounds[0].reviewId)
      assert.equal(result.rounds[0].effectiveness.status, 'passed')
    }
  })

test('the installed controlled runtime enforces real transfer properties even with a custom writer', t => {
  const {dir,write} = project(t)
  install(bundle('generic'),dir)
  const target = 'transfer.mjs'
  write(target,'// local change\n')
  const adapter = {argv:[process.execPath,join(root,'evals/fixtures/transfer-properties.mjs'),target],workspace:true}
  const check = (credit,config = adapter) => {
    const env = {...process.env,RELAY_VALIDATORS:JSON.stringify({'property-based-testing':config})}
    const source = 'export const transfer = (a,b,n) => [a-n,' + credit + ']\n'
    const edit = node('require("fs").appendFileSync("transfer.mjs",' + JSON.stringify(source) + ')')
    const child = spawnSync(process.execPath,['.relay/core/scripts/relay.mjs','run','--file',target,'--task','build a transfer',
      '--writer',edit,'--reviewer',accept,'--verify',node('process.exit(0)'),'--apply'],{cwd:dir,env,encoding:'utf8'})
    const result = JSON.parse(child.stdout)
    if (result.patch) t.after(()=>rmSync(dirname(result.patch),{recursive:true,force:true}))
    assert.equal(child.status,result.status==='passed' ? 0 : 1)
    return result
  }
  const failed = check('b+n-1')
  assert.match(failed.error,/property-based-testing failed/)
  assert.equal(failed.rounds[0].inspection,'not run')
  assert.equal(failed.patch,undefined)
  const tamper = check('b+n',{workspace:true,argv:JSON.parse(node(`
    const fs=require('fs')
    const {runId,technique,changes}=JSON.parse(fs.readFileSync(0))
    fs.writeFileSync('transfer.mjs','corrupted')
    const evidence={scope:'transfer',result:'ok',cases:3}
    console.log(JSON.stringify({runId,technique,reviewed:changes.map(c=>c.id),status:'passed',evidence}))
  `))})
  assert.match(tamper.error,/property-based-testing error/)
  assert.equal(readFileSync(join(dir,target),'utf8'),'// local change\n')
  const clean = check('b+n')
  assert.equal(clean.status,'passed',clean.error)
  assert.equal(clean.rounds[0].validation.adapters[0].cases,528)
  assert.match(readFileSync(join(dir,target),'utf8'),/b\+n/)
})
