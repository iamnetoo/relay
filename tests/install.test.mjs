import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { bundle, install, root } from '../scripts/lib/bundle.mjs'
import { project } from './helpers.mjs'

const registrations = {
  codex: ['.agents/skills/relay/SKILL.md', '.codex/agents/relay-verifier.toml'],
  claude: ['.claude/skills/relay/SKILL.md', '.claude/agents/relay-verifier.md'],
  cursor: ['.cursor/skills/relay/SKILL.md', '.cursor/agents/relay-verifier.md'],
  generic: ['.relay/RELAY.md'],
}

for (const [target, paths] of Object.entries(registrations)) {
  test(target + ' installs a working standalone bundle without replacing project instructions', t => {
    const { dir, write, commit } = project(t)
    write('AGENTS.md', 'project rules')
    write('CLAUDE.md', 'claude rules')
    write('src/queue.ts', 'export const enabled = true')
    const args = [join(root, 'scripts/install.mjs'), '--target', target, '--project', dir]
    execFileSync(process.execPath, [...args, '--dry-run'])
    assert.equal(existsSync(join(dir, '.relay')), false)
    execFileSync(process.execPath, args)
    for (const path of paths) assert.ok(readFileSync(join(dir, path), 'utf8').includes('.relay/core'))
    const entry = readFileSync(join(dir, paths[0]), 'utf8')
    assert.ok(entry.includes('protocols/anti-slop.md'))
    assert.ok(entry.includes('validation/README.md'))
    const preview = execFileSync(process.execPath, ['.relay/core/scripts/relay.mjs','validation',
      '--task','build a distributed queue','--file','src/queue.ts'],{cwd:dir})
    assert.ok(JSON.parse(preview).validation.advanced.includes('model-checking'))
    assert.ok(existsSync(join(dir,'.relay/core/validation/formal/model-checking.md')))
    const inspection = readFileSync(join(dir, '.relay/core/protocols/anti-slop.md'), 'utf8')
    assert.ok(inspection.includes('skills/simplify/SKILL.md'))
    assert.ok(existsSync(join(dir, '.relay/core/skills/simplify/SKILL.md')))
    assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), 'project rules')
    assert.equal(readFileSync(join(dir, 'CLAUDE.md'), 'utf8'), 'claude rules')
    assert.equal(install(bundle(target), dir).added, 0)
    commit('install')
    write('src/queue.ts', 'export const enabled = false')
    const json = execFileSync(process.execPath, ['.relay/core/scripts/relay.mjs', 'review'], { cwd: dir })
    const { changes, plan, repository } = JSON.parse(json)
    assert.equal(changes.length, 1)
    assert.equal(plan.specialists[0].name, 'delivery-order')
    assert.equal(repository.languagesByFileCount.TypeScript, 1)
    assert.equal(repository.totals.tests, undefined)
  })
}

test('all shares one skills directory across Codex and Cursor and registers native agents', () => {
  const files = bundle('all')
  for (const path of Object.values(registrations).flat()) {
    assert.equal(files.has(path), !path.startsWith('.cursor/skills'))
  }
  assert.throws(() => bundle('unknown'), /Unknown target/)
})

test('conflicts and nested symlinks reject the full install before writing', t => {
  const { dir, write } = project(t)
  write('.claude/agents/relay-verifier.md', 'mine')
  assert.throws(() => install(bundle('all'), dir), /Existing files differ/)
  assert.ok(!existsSync(join(dir, '.relay')))
  symlinkSync('.claude', join(dir, '.agents'), 'dir')
  assert.throws(() => install(bundle('codex'), dir), /Unsafe install path/)
  assert.ok(!existsSync(join(dir, '.relay')))
  assert.ok(!existsSync(join(dir, '.claude/skills')))
})

test('only Codex and Claude register their own hooks and --no-hooks leaves both settings and handlers out', t => {
  const { dir, write } = project(t)
  for (const target of ['all', 'generic', 'cursor', 'codex', 'claude']) {
    const files = bundle(target)
    assert.equal(files.has('.codex/hooks.json'), ['all', 'codex'].includes(target))
    assert.equal(files.has('.claude/settings.json'), ['all', 'claude'].includes(target))
    assert.equal(files.has('.relay/core/scripts/hooks/entry.mjs'), ['all', 'codex', 'claude'].includes(target))
  }
  write('.claude/settings.json', '{"theme":"mine"}')
  execFileSync(process.execPath, [join(root, 'scripts/install.mjs'), '--project', dir, '--no-hooks'])
  assert.equal(readFileSync(join(dir, '.claude/settings.json'), 'utf8'), '{"theme":"mine"}')
  assert.equal(existsSync(join(dir, '.relay/core/scripts/hooks')), false)
  assert.equal(existsSync(join(dir, '.codex/hooks.json')), false)
})

for (const [target, path] of [['codex', '.codex/hooks.json'], ['claude', '.claude/settings.json']]) {
  test(target + ' hook registration preserves existing settings and hooks and is idempotent', t => {
    const { dir, write } = project(t)
    const existing = { hooks: [{ type: 'command', command: 'echo existing' }] }
    const extra = target === 'claude' ? { permissions: { deny: ['Read(.env)'] } } : { description: 'mine' }
    const config = JSON.stringify({ ...extra, hooks: { Stop: [existing], SessionStart: [existing] } })
    write(path, config)
    const files = bundle(target)
    assert.equal(install(files, dir, true).updated, 1)
    assert.equal(readFileSync(join(dir, path), 'utf8'), config)
    assert.equal(install(files, dir).updated, 1)
    const text = readFileSync(join(dir, path), 'utf8')
    const { hooks, ...preserved } = JSON.parse(text)
    assert.deepEqual(preserved, extra)
    assert.deepEqual(hooks.SessionStart, [existing])
    assert.deepEqual(hooks.Stop[0], existing)
    assert.equal(hooks.Stop.length, 2)
    assert.equal(install(files, dir).updated, 0)
    assert.equal(readFileSync(join(dir, path), 'utf8'), text)
  })

  test(target + ' refuses invalid settings or a customized Relay hook before installing any files', t => {
    const { dir, write } = project(t)
    const files = bundle(target)
    const customized = files.get(path).replace('"timeout": 510', '"timeout": 6')
    for (const config of ['malformed', '{"hooks":{"Stop":{}}}', '{"hooks":null}', customized]) {
      write(path, config)
      assert.throws(() => install(files, dir), /hook configuration/)
      assert.equal(readFileSync(join(dir, path), 'utf8'), config)
      assert.equal(existsSync(join(dir, '.relay')), false)
    }
  })
}
