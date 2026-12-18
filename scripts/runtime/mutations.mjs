import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { executeAsync } from './runner.mjs'
import { syntaxChecks } from './checks.mjs'
import { assertSnapshot, copySnapshot, safePath, snapshot } from './workspace.mjs'

const swaps = new Map([
  ['>=','>'],['>','>='],['<=','<'],['<','<='],['===','!=='],['!==','==='],
  ['&&','||'],['||','&&'],['Math.min','Math.max'],['Math.max','Math.min'],
])
const tests = /(?:^|\/)(?:__tests__|tests?|specs?|fixtures?|mocks?|e2e)\/|(?:^|[./_-])(?:tests?|specs?|mocks?|fixtures?)[._-]|(?:^|\/)cases\.json$/i
export const isTestPath = path => tests.test(path)
const js = /\.(?:mjs|cjs|js)$/
const operators = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|(["'`])(?:\\[\s\S]|(?!\1)[^\\])*(?:\1|$)|=>|>>>?=?|<<=?|>=|<=|!==|===|&&|\|\||<|>|\bMath\.(?:min|max)\b|\//g

// Tokenize locally to skip comments and literals. Only whole operators inside
// an attributed insertion can be replaced. Slash ambiguity skips the line.
export function candidates(chunks, project) {
  const files = new Map()
  for (const c of chunks) {
    if (!['create','edit'].includes(c.kind) || !c.text || !js.test(c.path) || isTestPath(c.path)) continue
    if (!files.has(c.path)) files.set(c.path, [])
    files.get(c.path).push(c)
  }
  const locations = []
  for (const [path, spans] of files) {
    const source = readFileSync(safePath(project, path), 'utf8')
    spans.sort((a,b) => a.start - b.start)
    for (const c of spans) {
      if (!Number.isSafeInteger(c.start) || c.start < 0 || source.slice(c.start, c.start + c.text.length) !== c.text) {
        throw Error('Stale mutation range')
      }
    }
    let i = 0, skip = -1
    for (const match of source.matchAll(operators)) {
      const [token] = match, at = match.index
      if (token === '/') {
        skip = source.indexOf('\n',at)
        if (skip === -1) break
      }
      if (at < skip || !swaps.has(token)) continue
      while (i < spans.length && spans[i].start + spans[i].text.length <= at) i++
      const c = spans[i]
      if (!c) break
      if (at < c.start || at + token.length > c.start + c.text.length) continue
      if (source[at + token.length] === '=' || /\b(?:for|while)\s*\(/.test(source.slice(Math.max(0,at-100),at).split('\n').at(-1))) continue
      locations.push({id:c.id, offset:at-c.start, from:token, to:swaps.get(token)})
      if (locations.length === 512) break
    }
    if (locations.length === 512) break
  }
  const count = Math.min(10, locations.length)
  return Array.from({length:count}, (_,i) => locations[Math.floor(i * locations.length / count)])
}

export async function probeChanges(project, state, chunks, verify, timeout, workers = 1) {
  if (!verify) return { status:'not run', probes:[] }
  if (!Number.isInteger(workers) || workers < 1 || workers > 4) throw Error('Expected 1 to 4 mutation workers')
  const plan = candidates(chunks, project)
  const probes = []
  const deadline = performance.now() + Math.min(timeout, 45000)
  async function trialAt(item,index) {
    if (performance.now() >= deadline) throw Error('Mutation budget exhausted')
    const chunk = chunks.find(c => c.id === item.id)
    if (!state.files.has(chunk.path)) throw Error('Mutation target missing from verification snapshot')
    const root = mkdtempSync(join(tmpdir(), 'relay-mutant-'))
    const copy = join(root,'trial')
    try {
      copySnapshot(project, copy, state)
      const file = safePath(copy,chunk.path)
      const source = readFileSync(file,'utf8')
      const pos = chunk.start + item.offset
      if (source.slice(pos, pos + item.from.length) !== item.from) throw Error('Stale mutation range')
      writeFileSync(file, source.slice(0,pos) + item.to + source.slice(pos + item.from.length))
      const trial = snapshot(copy)
      const probe = { ...item, probe:String(index + 1) }
      probes[index] = probe
      try { syntaxChecks(copy,[chunk]) } catch (error) {
        if (!error.invalidSyntax) throw error
        probe.outcome = 'invalid'
        return
      }
      const remaining = Math.floor(deadline - performance.now())
      if (remaining <= 0) throw Error('Mutation budget exhausted')
      try {
        await executeAsync('verify',verify,copy,'',Math.min(remaining,10000))
        probe.outcome = 'survived'
      } catch (error) {
        if (error.exitStatus !== 1) throw error
        probe.outcome = 'rejected'
      }
      assertSnapshot(copy,trial)
    } finally {
      rmSync(root,{recursive:true,force:true})
    }
  }
  // Drain all in-flight trials before the parent can discard their source.
  let next = 0, failure
  async function worker() {
    while (!failure && next < plan.length) {
      const index = next++
      try { await trialAt(plan[index],index) } catch (error) { failure ??= error }
    }
  }
  await Promise.all(Array.from({length:Math.min(workers,plan.length)},worker))
  if (failure) throw failure
  if (plan.length && performance.now() > deadline) throw Error('Mutation budget exhausted')
  return {status: probes.length ? 'executed' : 'no eligible operators', probes}
}
