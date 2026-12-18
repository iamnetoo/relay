import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { root } from '../scripts/lib/bundle.mjs'

export function project(t) {
  const dir = mkdtempSync(join(tmpdir(), 'relay-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  function write(path, content) {
    const file = join(dir, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  function git(...args) {
    return execFileSync('git', ['-c', 'user.name=Relay Test', '-c', 'user.email=test@example.org',
      '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args],
    { cwd: dir, encoding: 'utf8' }).trim()
  }
  function commit(message) {
    git('add', '-A')
    git('commit', '-qm', message)
    return git('rev-parse', 'HEAD')
  }
  function run(...args) {
    return JSON.parse(execFileSync(process.execPath, [join(root, 'scripts/relay.mjs'), ...args],
      { cwd: dir, encoding: 'utf8', stdio: 'pipe' }))
  }
  git('init', '-q', '-b', 'main')
  return { dir, write, git, commit, run }
}
