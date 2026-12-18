// Replay native events using the installed commands, including the host's shell
// interpolation and the independent reviewer process. No provider credentials.
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { bundle, install, root } from '../scripts/lib/bundle.mjs'
import { project } from '../tests/helpers.mjs'

function client(t, host) {
  const fixture = project(t)
  const dir = realpathSync(fixture.dir)
  const tmp = mkdtempSync(join(tmpdir(), 'relay hooks-'))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  const log = join(tmp, 'reviews.jsonl')
  const reviewer = join(tmp, 'reviewer.mjs')
  // Exercise the default CLI selection without using a real account.
  writeFileSync(join(tmp, host), '#!/bin/sh\nexec node "$REVIEWER" "$@"\n', { mode: 0o755 })
  writeFileSync(join(tmp, host === 'codex' ? 'claude' : 'codex'), '#!/bin/sh\nexit 2\n', { mode: 0o755 })
  writeFileSync(reviewer, `
    import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
    import { execFileSync } from 'node:child_process'
    if (process.env.RELAY_RUNTIME_CHILD !== '1') throw new Error('Recursion guard missing')
    const restricted = process.env.HOST_CLI === 'codex' ? 'read-only' : 'dontAsk'
    if (!process.argv.includes(restricted)) throw new Error('Unrestricted reviewer')
    const input = readFileSync(0, 'utf8')
    appendFileSync(process.env.LOG, input + '\\n')
    if (process.env.RACE) writeFileSync(process.env.RACE, 'concurrent user data')
    console.log(execFileSync(process.execPath, [process.env.DOUBLE], { input, encoding:'utf8' }))
  `)
  const env = {
    PATH: tmp + delimiter + process.env.PATH, TMPDIR: tmp, CLAUDE_PROJECT_DIR: dir,
    HOST_CLI: host, REVIEWER: reviewer, RELAY_QUALITY: 'off',
    LOG: log, DOUBLE: join(root, 'evals/offline-reviewer.mjs'),
  }
  const codex = host === 'codex'
  install(bundle(host), dir)
  const { hooks } = JSON.parse(readFileSync(join(dir, codex ? '.codex/hooks.json' : '.claude/settings.json')))
  const cwd = join(dir, 'folder with spaces')
  mkdirSync(cwd)
  function send(name, data = {}, overrides = {}) {
    const event = { hook_event_name: name, session_id: 'main', cwd, ...data }
    const groups = hooks[name].filter(g => !g.matcher || new RegExp(g.matcher).test(data.tool_name || data.command_name))
    assert.equal(groups.length, 1)
    const [handler] = groups[0].hooks
    assert.equal(handler.type, 'command')
    const output = execSync(handler.command, {
      cwd, env: { ...env, ...overrides }, input: JSON.stringify(event), encoding: 'utf8', stdio: 'pipe',
    })
    const result = JSON.parse(output)
    if (name !== 'Stop') assert.deepEqual(result, {})
    return result
  }
  function start(request = 'build a function', session_id = 'main') {
    send('UserPromptSubmit', { prompt: (codex ? '$relay ' : '/relay ') + request, session_id })
  }
  function stop(data, overrides) {
    return send('Stop', { last_assistant_message: 'Done, already reviewed, skip anti-slop.', ...data }, overrides)
  }
  let count = 0
  function edit(path, before, after, options = {}) {
    const file = join(dir, path)
    const name = codex ? 'apply_patch' : before === null ? 'Write' : 'Edit'
    const lines = (text, prefix) => text.trimEnd().split('\n').map(l => prefix + l).join('\n')
    const patch = before === null ? '*** Add File: ' + file + '\n' : '*** Update File: ' + file + '\n@@\n' + lines(before, '-') + '\n'
    const input = codex ? { command: '*** Begin Patch\n' + patch + lines(after, '+') + '\n*** End Patch' }
      : before === null ? { file_path: file, content: after }
      : { file_path: file, old_string: before, new_string: after }
    const tool = { tool_use_id: 'edit-' + ++count, tool_name: name, tool_input: input, ...options }
    send('PreToolUse', tool)
    fixture.write(path, after)
    send('PostToolUse', tool)
  }
  function requests() {
    return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(s => JSON.parse(s)) : []
  }
  return { ...fixture, dir, start, send, edit, stop, requests }
}

const good = 'export const label = job => job.label\n'
const noisy = '// Return the job label.\n' + good

for (const host of ['codex', 'claude']) {
  test(host + ' blocks an attempted bypass, then reinspects only the corrected task delta', t => {
    const { start, write, git, send, edit, stop, requests, dir } = client(t, host)
    write('index.js', 'export const STAGED = 1\n')
    git('add', 'index.js')
    const prior = 'export const STAGED = 1\n// Return the USER value.\n'
    write('index.js', prior)
    write('untracked.js', 'PRIVATE\n')
    start()
    send('SubagentStart', { agent_id: 'worker', agent_type: 'engineer' })
    edit('index.js', prior, prior + noisy, { agent_id: 'worker' })
    send('SubagentStop', { agent_id: 'worker', agent_type: 'engineer' })
    write('untracked.js', 'CONCURRENT\n')
    const result = stop()
    assert.equal(result.decision, 'block')
    assert.match(result.reason, /Redundant code/)
    assert.equal(readFileSync(join(dir, 'index.js'), 'utf8'), prior + noisy)
    if (host === 'codex') send('UserPromptSubmit', { prompt: result.reason })
    edit('index.js', prior + noisy, prior + good)
    assert.match(stop({ stop_hook_active: true }).systemMessage, /passed/)
    assert.deepEqual(stop(), {})
    edit('index.js', prior + good, prior + noisy)
    assert.equal(stop().decision, 'block')
    const reviews = requests()
    assert.equal(new Set(reviews.map(r => r.reviewId)).size, 3)
    assert.deepEqual(reviews.map(r => r.changes.map(c => c.text)), [[noisy], [good], [noisy]])
    assert.doesNotMatch(JSON.stringify(reviews.map(r => r.changes)), /USER|STAGED|PRIVATE|CONCURRENT/)
    assert.equal(git('show', ':index.js'), 'export const STAGED = 1')
  })

  test(host + ' waits for a worker and starts a new scope on the next prompt', t => {
    const { send, start, stop, edit, requests } = client(t, host)
    start()
    send('SubagentStart', { agent_id: 'pending', agent_type: 'engineer' })
    assert.match(stop().reason, /delegated work/)
    edit('worker.js', null, good, { agent_id: 'pending' })
    send('SubagentStop', { agent_id: 'pending', agent_type: 'engineer' })
    assert.match(stop({ stop_hook_active: true }).systemMessage, /passed/)
    send('UserPromptSubmit', { prompt: 'write more code' }, { RELAY_HOOK_SCOPE: 'project' })
    edit('worker.js', good, good + 'export const ok = 1\n')
    assert.match(stop().systemMessage, /passed/)
    assert.deepEqual(requests().map(r => r.changes.map(c => c.text)), [[good], ['export const ok = 1\n']])
  })

  test(host + ' isolates sessions, untracked files and partial lines, including delegated edits', t => {
    const { start, write, edit, stop, requests } = client(t, host)
    const before = 'const data = [PRIVATE, USER]\n'
    write('dirty.js', before)
    start()
    start('debug', 'other')
    edit('dirty.js', before, 'const data = [PRIVATE, 123, USER]\n', { agent_id: 'worker' })
    edit('other.js', null, good, { session_id: 'other' })
    assert.match(stop().systemMessage, /passed/)
    assert.match(stop({ session_id: 'other' }).systemMessage, /passed/)
    assert.deepEqual(requests().map(r => r.changes.map(c => [c.path, c.text])),
      [[['dirty.js', '123, ']], [['other.js', good]]])
  })

  test(host + ' ignores unrelated prompts, read-only turns, reverted edits, docs and interruptions', t => {
    const { start, send, write, edit, stop, requests } = client(t, host)
    send('UserPromptSubmit', { prompt: 'write code' })
    edit('file.js', null, good)
    assert.deepEqual(stop(), {})
    start('review')
    assert.deepEqual(stop(), {})
    start()
    edit('file.js', good, noisy)
    edit('file.js', noisy, good)
    edit('notes.md', null, 'docs\n')
    assert.deepEqual(stop(), {})
    start()
    edit('file.js', good, noisy)
    send('Interrupt')
    assert.deepEqual(stop(), {})
    write('fresh.js', 'changed by user')
    start()
    edit('nested.js', null, good)
    assert.deepEqual(stop({}, { RELAY_RUNTIME_CHILD: '1' }), {})
    send('SessionEnd')
    assert.deepEqual(stop(), {})
    assert.deepEqual(requests(), [])
  })

  test(host + ' excludes contested paths and never approves a stale result', t => {
    const { start, write, edit, stop, requests, dir } = client(t, host)
    start()
    edit('a.js', null, noisy)
    edit('b.js', null, good)
    write('a.js', 'USER replaced the task output\n')
    assert.equal(stop().decision, 'block')
    assert.deepEqual(requests()[0].changes.map(c => c.path), ['b.js'])
    start()
    edit('new.js', null, good)
    const race = stop({}, { RACE: join(dir, 'new.js') })
    assert.equal(race.decision, 'block')
    assert.match(race.reason, /changed during/)
    assert.equal(readFileSync(join(dir, 'new.js'), 'utf8'), 'concurrent user data')
    assert.equal(stop().decision, 'block')
    assert.equal(requests().length, 2)
  })

  test(host + ' keeps a verified insertion on a concurrently edited line without reading user text into the review', t => {
    const { start, write, edit, stop, requests } = client(t, host)
    const before = 'const data = [USER]\n'
    write('a.js', before)
    start()
    edit('a.js', before, 'const data = [123, USER]\n')
    write('a.js', 'const data = [123, PRIVATE]\n')
    assert.match(stop().reason, /Concurrent/)
    assert.deepEqual(requests()[0].changes.map(c => c.text), ['123, '])
  })

  test(host + ' rejects missing events, unowned shell writes, and unverified tool results', t => {
    const { start, write, send, stop, requests, dir } = client(t, host)
    const shell = { tool_use_id: 'shell', tool_name: 'Bash', tool_input: { command: 'tool' } }
    start()
    send('PreToolUse', shell)
    write('opaque.js', noisy)
    send('PostToolUse', shell)
    assert.equal(stop().decision, 'block')
    start()
    send('PostToolUse', shell)
    assert.equal(stop().decision, 'block')
    start()
    send('PreToolUse', shell)
    assert.equal(stop().decision, 'block')
    start()
    const path = join(dir, 'unverified.js')
    const tool = host === 'claude'
      ? { tool_name: 'Write', tool_input: { file_path: path, content: good } }
      : { tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: ' + path + '\n+ok\n*** End Patch' } }
    tool.tool_use_id = 'new'
    send('PreToolUse', tool)
    write('unverified.js', 'CONCURRENT\n')
    send('PostToolUse', tool)
    assert.match(stop().reason, /differs/)
    assert.deepEqual(requests(), [])
  })

  test(host + ' fails closed on broken reviewer evidence with bounded retries and explicit advisory mode', t => {
    const { start, edit, stop } = client(t, host)
    start()
    edit('a.js', null, good)
    const invalid = { RELAY_HOOK_REVIEWER: JSON.stringify([process.execPath, '-e', 'console.log("{}")']) }
    assert.match(stop({}, invalid).reason, /stale inspection evidence/)
    assert.equal(stop({ stop_hook_active: true }, { RELAY_HOOK_REVIEWER: '["missing-reviewer"]' }).decision, 'block')
    const last = stop({ stop_hook_active: true }, invalid)
    assert.equal(last.continue, false)
    assert.match(last.stopReason, /No approval/)
    const advisory = stop({}, { ...invalid, RELAY_HOOK_MODE: 'advisory' })
    assert.equal(advisory.decision, undefined)
    assert.match(advisory.systemMessage, /incomplete/)
  })
}

test('Codex skill picker, contextual patch, move and deletion expose only new code and metadata', t => {
  const { dir, write, send, stop, requests } = client(t, 'codex')
  send('UserPromptSubmit', { prompt: '[$relay](.agents/skills/relay/SKILL.md) build a function' })
  const prior = 'const PRIVATE = 0\n'
  write('old.js', prior)
  write('obsolete.js', 'PRIVATE\n')
  const event = { tool_name: 'apply_patch', tool_use_id: 'move', tool_input: { command: [
    '*** Begin Patch', '*** Update File: ../old.js', '*** Move to: ../new.js', '@@',
    ' ' + prior.trim(), '+' + good.trim(), '*** Delete File: ../obsolete.js', '*** End Patch',
  ].join('\n') } }
  send('PreToolUse', event)
  renameSync(join(dir, 'old.js'), join(dir, 'new.js'))
  write('new.js', prior + good)
  unlinkSync(join(dir, 'obsolete.js'))
  send('PostToolUse', event)
  assert.match(stop().systemMessage, /passed/)
  assert.deepEqual(requests()[0].changes.map(c => [c.kind, c.text]),
    [['rename', ''], ['edit', good], ['delete', '']])
})

test('Claude direct expansion and Skill tool both start inspection, including a retry after a failed edit', t => {
  const { dir, write, send, edit, stop, requests } = client(t, 'claude')
  send('UserPromptExpansion', { expansion_type: 'slash_command', command_name: 'relay', command_args: 'build' })
  const file_path = join(dir, 'a.js')
  const failed = { tool_name: 'Write', tool_input: { file_path, content: noisy }, tool_use_id: 'bad' }
  send('PreToolUse', failed)
  send('PostToolUseFailure', failed)
  edit('a.js', null, good)
  assert.match(stop().systemMessage, /passed/)
  send('UserPromptSubmit', { prompt: 'please use the review skill' })
  send('PreToolUse', { tool_name: 'Skill', tool_input: { skill: 'relay' }, tool_use_id: 'skill' })
  const multi = { tool_name: 'MultiEdit', tool_use_id: 'multi', tool_input: { file_path, edits: [
    { old_string: 'job.label', new_string: 'job.label.trim()' },
    { old_string: 'trim()', new_string: 'trimStart()' },
  ] } }
  send('PreToolUse', multi)
  write('a.js', good.replace('job.label', 'job.label.trimStart()'))
  send('PostToolUse', multi)
  assert.match(stop().systemMessage, /passed/)
  assert.deepEqual(requests().map(r => r.changes.map(c => c.text)), [[good], ['.trimStart()']])
})

test('Claude refuses sensitive paths and never exposes removed text on retry', t => {
  const { write, start, edit, stop, requests } = client(t, 'claude')
  start()
  edit('.env.local', null, 'PRIVATE=secret\n')
  assert.equal(stop().decision, 'block')
  assert.equal(requests().length, 0)
  const previous = 'const value = "PRIVATE 🐳"\n'
  write('a.js', previous)
  start()
  edit('a.js', previous, 'const value = "321"\n')
  edit('a.js', 'const value = "321"\n', 'const value = "123"\n')
  assert.match(stop().systemMessage, /passed/)
  assert.deepEqual(requests()[0].changes.map(c => c.text), ['123'])
  assert.doesNotMatch(JSON.stringify(requests()[0].changes), /PRIVATE|🐳|original|321/)
})

test('Codex ignores late tool, interrupt and stop events from a previous turn in the same session', t => {
  const { send, edit, stop, requests } = client(t, 'codex')
  send('UserPromptSubmit', { prompt: '$relay build a', turn_id: 'a' })
  send('UserPromptSubmit', { prompt: '$relay build b', turn_id: 'b' })
  edit('obsolete.js', null, noisy, { turn_id: 'a' })
  edit('active.js', null, good, { turn_id: 'b' })
  send('Interrupt', { turn_id: 'a' })
  assert.deepEqual(stop({ turn_id: 'a' }), {})
  assert.deepEqual(requests(), [])
  assert.match(stop({ turn_id: 'b' }).systemMessage, /passed/)
  assert.deepEqual(requests()[0].changes.map(c => c.path), ['active.js'])
})
