import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import { extname, basename, join } from 'node:path'

const git = (cwd, ...args) => execFileSync('git', [
  '--no-optional-locks', '--no-pager', '--literal-pathspecs',
  '-c', 'core.fsmonitor=false', ...args,
], {
  cwd, input: '', encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
  stdio: ['pipe', 'pipe', 'pipe'],
})

function revision(root, ref) {
  try {
    return git(root, 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim()
  } catch {
    return null
  }
}

function resolve(root, ref) {
  const id = revision(root, ref)
  if (!id) throw new Error('Cannot resolve local revision ' + JSON.stringify(ref))
  return id
}

function nul(text) {
  return text.split('\0').filter(Boolean)
}

function projectRoot(cwd) {
  try {
    return git(cwd, 'rev-parse', '--show-toplevel').trimEnd()
  } catch {
    throw new Error('Run from a Git working tree or pass --project <path>.')
  }
}

const languages = new Map(Object.entries({
  js: 'JavaScript', mjs: 'JavaScript', jsx: 'JavaScript', cjs: 'JavaScript',
  ts: 'TypeScript', tsx: 'TypeScript', go: 'Go', py: 'Python', rb: 'Ruby',
  rs: 'Rust', java: 'Java', kt: 'Kotlin', cs: 'C#', swift: 'Swift', php: 'PHP',
  cpp: 'C++', c: 'C', sql: 'SQL', tf: 'Terraform', vue: 'Vue', ex: 'Elixir',
}))

export function inventory(paths) {
  // Relay's own recipes (especially skills/test) are not project code or tests.
  paths = paths.filter(path => !path.startsWith('.relay/core/'))
  const facts = { manifests: [], tests: [], decisions: [], automation: [], entrypoints: [] }
  const totals = {}
  const counts = {}
  for (const path of paths) {
    const name = basename(path)
    const lang = languages.get(extname(path).slice(1))
    if (lang) counts[lang] = (counts[lang] || 0) + 1
    const matches = {
      manifests: /^(package\.json|pnpm-workspace\.yaml|Cargo\.toml|go\.(mod|work)|pyproject\.toml|requirements.*\.txt|Gemfile|composer\.json|pom\.xml|build\.gradle(\.kts)?|.*\.csproj|Package\.swift|mix\.exs)$/i.test(name),
      tests: /(^|\/)(__tests__|tests?|specs?|e2e)\/|[._](test|spec)\.|\/test_|^test_/.test(path),
      decisions: /(^|\/)(adr|decisions|architecture)\/|^(readme|architecture|contributing|agents|claude)\.md$/i.test(path) || /^(readme|architecture|contributing)\.md$/i.test(name),
      automation: /(^|\/)\.github\/workflows\/|^(Makefile|Taskfile.yml|Dockerfile|Jenkinsfile|\.gitlab-ci.yml)$/.test(path),
      entrypoints: !!lang && /^(main|server|app|index|cli|__main__)\.[a-z]+$/i.test(name),
    }
    for (const [key, match] of Object.entries(matches)) {
      if (!match) continue
      totals[key] = (totals[key] || 0) + 1
      if (facts[key].length < 16) facts[key].push(path)
    }
  }
  return { files: paths.length, languagesByFileCount: counts, totals, examples: facts }
}

function files(root, head) {
  if (head) return nul(git(root, 'ls-tree', '-r', '--name-only', '-z', head))
  const deleted = new Set(nul(git(root, 'ls-files', '--deleted', '-z')))
  return [...new Set(nul(git(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard')))]
    .filter(path => !deleted.has(path))
}

export function context({ project, head }) {
  const root = projectRoot(project)
  const target = head ? resolve(root, head) : null
  return { target: target || 'working tree', ...inventory(files(root, target)) }
}

const diffArgs = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=none']
const skipContent = /(^|\/)(\.env($|\.)|id_(rsa|ed25519)|credentials($|\.)|secrets?($|[./])|.*\.(pem|key|p12)$)/i

// Inspect only bounded changed lines. Never pass source text through to plan output.
function sample(root, range, status, path) {
  if (skipContent.test(path)) return null
  try {
    if (status === '?') {
      const full = join(root, path)
      const stat = lstatSync(full)
      if (!stat.isFile() || stat.size > 128 * 1024) return null
      const text = readFileSync(full, 'utf8')
      return text.includes('\0') ? null : text
    }
    const patch = git(root, ...diffArgs, '--no-color', '--unified=0', ...range, '--', path)
    if (patch.length > 128 * 1024 || /^Binary files /m.test(patch)) return null
    return patch.split('\n').filter(line => /^[+-]/.test(line) && !/^(\+\+\+|---) /.test(line)).join('\n')
  } catch {
    return null
  }
}

export function comparison({ project, base, head }) {
  const root = projectRoot(project)
  const current = revision(root, 'HEAD')
  const target = head ? resolve(root, head) : current
  let start
  let reason
  if (base) {
    start = resolve(root, base)
    reason = 'explicit base'
  } else if (target) {
    for (const ref of ['refs/remotes/origin/HEAD', 'refs/heads/main', 'refs/heads/master']) {
      const candidate = revision(root, ref)
      if (!candidate) continue
      start = candidate
      reason = 'inferred from ' + ref
      break
    }
    if (!start && head) throw new Error('Supply --base for this target. No default branch found.')
    if (!start) {
      start = current
      reason = 'HEAD fallback, local changes only'
    }
  } else {
    start = git(root, 'hash-object', '-t', 'tree', '--stdin').trim()
    reason = 'unborn branch, comparing with empty tree'
  }
  if (target && target !== start) {
    try {
      start = git(root, 'merge-base', start, target).trim()
    } catch {
      throw new Error('No local merge base. Check history and the selected revisions.')
    }
  }
  const range = head ? [start, target] : [start]
  const records = nul(git(root, ...diffArgs, '--name-status', '-z', ...range, '--'))
  const changes = []
  for (let i = 0; i < records.length; i += 2) {
    changes.push({ status: records[i], path: records[i + 1] })
  }
  if (!head) {
    const existing = new Set(changes.map(c => c.path))
    for (const path of nul(git(root, 'ls-files', '--others', '--exclude-standard', '-z'))) {
      if (!existing.has(path)) changes.push({ status: '?', path })
    }
  }
  let remaining = 1024 * 1024
  for (const [i, change] of changes.entries()) {
    const text = i < 100 && remaining > 0 ? sample(root, range, change.status, change.path) : null
    change.text = text !== null && text.length <= remaining ? text : null
    remaining -= change.text?.length || 0
  }
  const scope = { base: start, reason, head: target, includesLocalChanges: !head }
  return { scope, changes, repository: inventory(files(root, head ? target : null)) }
}
