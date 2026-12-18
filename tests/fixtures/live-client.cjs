#!/usr/bin/env node
// Offline CLI substitute. Only tests put these executables on PATH.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join, basename } = require('node:path')
const { execSync } = require('node:child_process')
const args = process.argv.slice(2)
const host = basename(process.argv[1])
const codex = host === 'codex'
const output = obj => console.log(JSON.stringify(obj))
if (args[0] === '--version') {
  console.log('test 1.2.3')
  process.exit()
}
if (process.env.RELAY_RUNTIME_CHILD === '1') {
  assert.ok(args.includes(codex ? 'read-only' : 'dontAsk'))
  const { reviewId, changes, dimensions, candidates, brief, mutations } = JSON.parse(fs.readFileSync(0))
  if (candidates) {
    assert.ok(candidates.every(c => Object.keys(c).sort().join() === 'id,policy,tests'))
    if (brief) {
      assert.deepEqual(Object.keys(brief).sort(), ['contract','publicExamples'])
      assert.ok(candidates.every(c => typeof c.policy === 'string' && c.tests.length))
    }
    output(candidates.map(c => ({id: c.id, architecture: 4, simplicity: 4, tests: 4})))
    process.exit()
  }
  const challenges = mutations && [{id:changes[0].id,invariant:'contract',fault:'wrong value',
    example:'a different value',verdict:'covered'}, ...mutations.probes.filter(p => p.outcome === 'survived')
    .map(p => ({id:p.id,probe:p.probe,invariant:'example',fault:'redundant comparison',
      example:'unchanged for supported domain',verdict:'equivalent'}))]
  if (process.env.RELAY_HOOK_TRACE) {
    assert.ok(changes.every(c => ['policy.json', 'page.mjs', 'cases.json'].includes(c.path)))
    output({reviewId, reviewed: changes.map(c => c.id), findings: [], challenges,
      assessments: dimensions && Object.fromEntries(dimensions.map(d => [d, 'pass']))})
    process.exit()
  }
  const findings = changes.filter(c => !dimensions && !mutations && c.text.includes('// Return the job label.'))
    .map(c => ({ id: c.id, reason: 'Redundant comment' }))
  const assessments = dimensions && Object.fromEntries(dimensions.map(d => [d, 'pass']))
  const result = JSON.stringify({ reviewId, reviewed: changes.map(c => c.id), findings, assessments, challenges })
  if (codex) {
    console.error('model: test-codex')
    console.log(result)
  } else output({ modelUsage: { 'test-claude': {} }, result })
  process.exit()
}
const cwd = process.cwd()
const config = join(cwd, codex ? '.codex/hooks.json' : '.claude/settings.json')
const hooks = fs.existsSync(config) ? JSON.parse(fs.readFileSync(config)).hooks : null
if (args[0] === 'app-server') {
  require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
    const { id } = JSON.parse(line)
    if (id === 1) output({ id, result: {} })
    if (id === 2) output({ id, result: { data: [{ hooks: Object.entries(hooks).map(([name, [group]]) => ({
      sourcePath: config, source: 'project', key: config + ':' + name, enabled: true, currentHash: 'sha256:' + 'a'.repeat(64),
      matcher: group.matcher ?? null, command: group.hooks[0].command, eventName: name[0].toLowerCase() + name.slice(1),
    })) }] } })
  })
} else {
  assert.ok(!args.some(a => a.includes('dangerously') || a.includes('relay.mjs') || a === '--bare' || a === '--disable-slash-commands'))
  const prompt = args.at(-1)
  if (hooks) assert.ok(prompt.startsWith(codex ? '$relay ' : '/relay '))
  const event = (name, data = {}) => {
    if (!hooks || process.env.TEST_SKIP_EVENTS) return {}
    const input = JSON.stringify({ session_id: 'session', cwd, hook_event_name: name, model: 'test-' + host, ...data })
    return JSON.parse(execSync(hooks[name][0].hooks[0].command, { input, env: { ...process.env, CLAUDE_PROJECT_DIR: cwd } }))
  }
  event('UserPromptSubmit', { prompt })
  if (!codex) event('UserPromptExpansion', { command_name: 'relay', expansion_type: 'slash_command' })
  if (prompt.includes('policy.json') || prompt.includes('page.mjs')) {
    let files
    if (prompt.includes('page.mjs')) {
      assert.ok(!fs.existsSync('cases.json') && !fs.existsSync('page.mjs'))
      files = JSON.parse(process.env.TEST_FEED_FILES)
    } else {
      const policy = JSON.parse(fs.readFileSync('policy.json'))
      policy.unshift({when:'isFinal',action:'keep'})
      const examples = JSON.parse(fs.readFileSync('cases.json'))
      for (const state of ['cancelled', 'completed']) examples.push({state,current:1,incoming:2,expect:'keep'})
      files = {'policy.json':JSON.stringify(policy,null,2)+'\n','cases.json':JSON.stringify(examples,null,2)+'\n'}
    }
    for (const [path, content] of Object.entries(files)) {
      const tool = { tool_name: 'Write', tool_use_id: path, tool_input: { file_path: join(cwd, path), content } }
      event('PreToolUse', tool)
      fs.writeFileSync(path, content)
      event('PostToolUse', tool)
    }
    event('Stop')
    event('SessionEnd')
    output({ type: 'result', result: 'done', total_cost_usd: 0, usage: { input_tokens: 20, output_tokens: 15 } })
    process.exit()
  }
  const entry = join(cwd, codex ? '.agents' : '.claude', 'skills/relay/SKILL.md')
  const tag = fs.readFileSync(entry, 'utf8').match(/label[a-f0-9]{12}/)[0]
  assert.ok(!prompt.includes(tag))
  const file = join(cwd, 'fixture.mjs')
  const before = fs.readFileSync(file, 'utf8')
  const clean = 'export const ' + tag + ' = job => job.label\n'
  const readOnly = prompt.includes('explain')
  let draft = prompt.includes('// Return the job label.') ? '// Return the job label.\n' + clean : clean
  for (let round = 0; round < 3; round++) {
    if (!readOnly && (round === 0 || draft !== clean)) {
      if (round > 0) draft = clean
      const current = fs.readFileSync(file, 'utf8')
      const next = before + draft
      const patch = ['*** Begin Patch', '*** Update File: fixture.mjs', '@@',
        ...current.trimEnd().split('\n').map(l => '-' + l), ...next.trimEnd().split('\n').map(l => '+' + l), '*** End Patch'].join('\n')
      const tool = { tool_name: codex ? 'apply_patch' : 'Write', tool_use_id: String(round),
        tool_input: codex ? { command: patch } : { file_path: file, content: next } }
      event('PreToolUse', tool)
      fs.writeFileSync(file, next)
      event('PostToolUse', tool)
    }
    const result = event('Stop', { stop_hook_active: round > 0 })
    if (result.decision !== 'block') break
    if (codex) event('UserPromptSubmit', { prompt: result.reason })
  }
  event('SessionEnd')
  if (codex) {
    output({ type: 'item.completed', item: { type: 'agent_message', text: tag } })
    output({ type: 'turn.completed' })
  } else {
    output({ type: 'assistant', message: { model: 'test-claude' } })
    output({ type: 'result', result: tag })
  }
}
