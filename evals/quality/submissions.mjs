import { lstatSync } from 'node:fs'
import { join } from 'node:path'

// Only the disposable benchmark installation gets this observer. It has
// exactly two public paths and no scorer, reference or hidden inputs.
export function observe(files, allowed) {
  const path = '.relay/core/scripts/hooks/entry.mjs'
  const entry = files.get(path)
  const anchor = '  const output = await handle(event)'
  if (!entry?.includes(anchor) || allowed.length !== 2 ||
      allowed.some(p => !/^[a-z]+\.(mjs|json)$/.test(p))) throw Error('Unsupported observation target')
  const observer = `
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { read } from './edits.mjs'

function capture() {
  const id = randomUUID()
  const dir = join(project, '..', 'submission-' + id)
  mkdirSync(dir, {mode:0o700})
  for (const path of ${JSON.stringify(allowed)}) {
    const text = read(project, path)
    if (text === null) continue
    if (Buffer.byteLength(text) > 32768) throw Error('Oversize submission')
    writeFileSync(join(dir, path), text, {flag:'wx',mode:0o600})
  }
  return id
}
`
  files.set(path, observer + entry.replace(anchor,
    "  if (event.hook_event_name === 'Stop') {\n" +
    "    try { evidence.sample = capture() } catch { evidence.sample = null }\n" +
    "  }\n" + anchor))
}

// Score only after the writer has exited. Preserve holes and attempt order.
// Never forward a snapshot, label or score to a writer, reviewer or grader.
export function submissions(dir, stops, scenario) {
  const ids = new Set()
  return stops.map(({sample, approved}, index) => {
    const attempt = { attempt:index + 1, approved:approved === true }
    if (!/^[a-f0-9-]{36}$/.test(sample) || ids.has(sample)) return attempt
    ids.add(sample)
    const path = join(dir, 'submission-' + sample)
    if (!lstatSync(path, {throwIfNoEntry:false})?.isDirectory()) return attempt
    const { scores, candidateHash } = scenario.candidate(path)
    return { ...attempt, scores, candidateHash }
  })
}
