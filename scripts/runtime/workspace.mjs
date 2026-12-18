import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmodSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const digest = value => createHash('sha256').update(value).digest('hex')

// Ignore session-specific Git state when comparing isolated trees.
export function git(cwd, args, differences = false) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
  Object.assign(env, { GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' })
  try {
    return execFileSync('git', ['--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false', ...args],
      { cwd, env, stdio: 'pipe', maxBuffer: 32 * 1024 * 1024 })
  } catch (error) {
    if (differences && error.status === 1 && !error.error && error.stdout?.length) return error.stdout
    throw new Error('Git ' + args[0] + ' failed. Check the selected project, paths and local Git installation.')
  }
}

const sensitive = /(^|\/)(\.git|\.env[^/]*|\.npmrc|\.pypirc|id_(rsa|ed25519)|credentials(\.[^/]*)?|secrets?(\.[^/]*)?|[^/]+\.(key|pem|p12))(\/|$)/i

export function safePath(root, path) {
  const parts = path.split('/')
  if (parts.some(p => !p || p === '.' || p === '..') || /[\\:\0]/.test(path) || sensitive.test(path)) {
    throw new Error('Unsupported or sensitive task path ' + JSON.stringify(path))
  }
  let file = root
  for (const part of parts) {
    file = join(file, part)
    if (lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Symlink in task scope')
  }
  return file
}

function walk(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    const path = prefix + item.name
    return item.isDirectory() ? walk(join(dir, item.name), path + '/') : [path]
  })
}

export function projectPaths(project) {
  const names = git(project, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
  return [...new Set(new TextDecoder('utf-8', { fatal: true }).decode(names).split('\0')
    .filter(p => p && !sensitive.test(p)))]
}

export function snapshot(dir, paths = walk(dir)) {
  const files = new Map()
  for (const path of paths) {
    const file = safePath(dir, path)
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat) continue
    if (!stat.isFile() || stat.nlink > 1) throw new Error('Expected a regular, unlinked file ' + JSON.stringify(path))
    files.set(path, { hash: digest(readFileSync(file)), executable: Boolean(stat.mode & 0o100) })
  }
  return { files, hash: digest(JSON.stringify([...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))) }
}

export function assertSnapshot(dir, expected, paths) {
  if (snapshot(dir, paths).hash !== expected.hash) throw new Error('Stale task snapshot. Changes require a new inspection.')
}

export function copySnapshot(from, to, state) {
  mkdirSync(to)
  for (const [path, { hash, executable }] of state.files) {
    const content = readFileSync(safePath(from, path))
    if (digest(content) !== hash) throw new Error('Source changed during snapshot')
    const file = join(to, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content, { flag: 'wx' })
    chmodSync(file, executable ? 0o755 : 0o644)
  }
}

export function diff(cwd, flags, a, b) {
  return git(cwd, ['diff', '--no-index', '--no-color', '--no-ext-diff', '--no-textconv',
    '--no-indent-heuristic', ...flags, '--', a, b], true)
}

export function patchFor(dir) {
  return diff(dir, ['--no-renames', '--binary', '--full-index'], 'before', 'work')
}

export function applyPatch(project, patch) {
  // The two leading components are Git's a/ or b/ and the private tree name.
  const args = ['-p2', '--whitespace=nowarn', '--', patch]
  git(project, ['apply', '--check', ...args])
  git(project, ['apply', ...args])
}
