import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { bundle, sources, targets, root } from './lib/bundle.mjs'
import { core } from './lib/review.mjs'
import { dimensions } from './runtime/quality.mjs'
import { techniques } from './runtime/validation.mjs'

const files = sources()
const paths = [...files.keys()]
const entry = files.get('skills/relay/SKILL.md')
const skills = paths.filter(p => p.startsWith('skills/'))
const agents = paths.filter(p => p.startsWith('agents/'))
const workflows = paths.filter(p => p.startsWith('workflows/'))
const principles = paths.filter(p => p.startsWith('principles/') && !p.endsWith('/index.md'))

function reference(source, target) {
  assert.ok(files.has(target), source + ' references missing ' + target)
}
for (const name of [...Object.values(techniques),'testing/mutation',...['minimal','standard','advanced','critical'].map(n => 'strategies/' + n)]) {
  reference('validation planner', 'validation/' + name + '.md')
}
for (const [path, body] of files) {
  if (!path.endsWith('.md')) continue
  assert.ok(body.trim().length > 120, 'Incomplete ' + path)
  for (const [, ref] of body.matchAll(/`((?:skills|agents|protocols|workflows|templates|principles|validation)\/[a-z0-9-./]+\.md)`/g)) {
    reference(path, ref)
  }
  for (const [, ref] of body.matchAll(/\]\(([^)]+\.md)\)/g)) {
    reference(path, posix.join(posix.dirname(path), ref))
  }
}
for (const path of skills) {
  const fields = files.get(path).match(/^---\nname: ([a-z0-9]+(?:-[a-z0-9]+)*)\ndescription: ([^\n]+)\n---\n/)
  assert.ok(fields, 'Missing portable skill metadata in ' + path)
  const [, name, description] = fields
  assert.equal(path, 'skills/' + name + '/SKILL.md')
  assert.ok(name.length <= 64 && description.length <= 1024 && !/[:<>]/.test(description))
  assert.ok(name === 'relay' || entry.includes('`' + path + '`') || entry.includes('`' + name + '`'), 'Unrouted ' + name)
}
for (const role of core) reference('review plan', 'agents/reviewers/' + role + '.md')
const protocol = 'protocols/implementation-quality.md'
for (const source of [entry, files.get(protocol), files.get('skills/test/SKILL.md'), files.get('protocols/anti-slop.md'), files.get('agents/engineer.md')]) {
  assert.ok(source.includes('protocols/test-effectiveness.md'), 'Missing automatic test effectiveness review')
}
for (const source of [entry, files.get('protocols/anti-slop.md'), files.get('agents/engineer.md')]) {
  assert.ok(source.includes(protocol), 'Missing implementation quality checks')
}
const rubric = files.get(protocol).match(/## Independent review([\s\S]+?)## Final verification/)?.[1]
for (const dimension of dimensions) assert.ok(rubric?.toLowerCase().includes('- ' + dimension + '.'), 'Missing ' + dimension)
for (const path of ['README.md', 'CONTRIBUTING.md', 'AGENTS.md', 'CLAUDE.md',
  'docs/getting-started.md', 'docs/review.md', 'docs/architecture.md', 'docs/runtime.md', 'docs/hooks.md',
  'docs/quality.md', 'docs/validation.md', 'docs/performance.md', 'docs/test-effectiveness.md', 'evals/README.md', 'evals/live/README.md', 'evals/quality/README.md']) {
  const text = readFileSync(join(root, path), 'utf8')
  for (const [, ref] of text.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^https?:\/\//.test(ref)) continue
    assert.ok(existsSync(join(root, posix.dirname(path), ref)), path + ' has broken link ' + ref)
  }
}
const readOnly = new Set(['workflows/code-review.md', 'workflows/investigation.md'])
for (const path of workflows) {
  assert.ok(skills.some(skill => files.get(skill).includes(path)), 'Unrouted ' + path)
  if (!readOnly.has(path)) {
    assert.ok(files.get(path).includes('`protocols/anti-slop.md`'), 'Missing automatic inspection in ' + path)
  }
}
for (const path of principles) {
  const index = posix.join(posix.dirname(path), 'index.md')
  assert.ok(files.get(index).includes('(' + posix.basename(path) + ')'), 'Unlisted ' + path)
}
for (const target of [...targets, 'all']) {
  const files = bundle(target)
  const entries = [...files].filter(([p]) => !p.startsWith('.relay/core/') && /(?:SKILL|RELAY)\.md$/.test(p))
  assert.ok(entries.length > 0)
  for (const [, text] of entries) assert.ok(text.includes('`.relay/core`'))
  for (const [path, text] of files) {
    assert.ok(!path.split('/').includes('..') && !posix.isAbsolute(path))
    if (path.startsWith('.relay/core/')) continue
    if (path.endsWith('.toml')) {
      const fields = Object.fromEntries(text.trim().split('\n').map(line => {
        const separator = line.indexOf(' = ')
        return [line.slice(0, separator), JSON.parse(line.slice(separator + 3))]
      }))
      assert.equal(fields.name, posix.basename(path, '.toml'))
      assert.ok(fields.description && fields.developer_instructions.includes('protocols/trust.md'))
    } else if (path.includes('/agents/')) {
      assert.ok(text.startsWith('---\nname: ' + posix.basename(path, '.md') + '\ndescription: "'))
    }
  }
}
console.log('Verified', skills.length, 'skills,', agents.length, 'agents,', principles.length, 'principles,', workflows.length, 'workflows and', targets.length, 'adapters.')
