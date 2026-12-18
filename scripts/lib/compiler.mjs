// Compile only trusted bundle inputs. Project data never enters a route.
export function compile(core) {
  const read = path => {
    const body = core.get(path)
    if (!body?.trim()) throw Error('Missing compiler input ' + path)
    return body.trim()
  }
  const routes = new Map()
  const router = read('skills/relay/SKILL.md')
  const split = router.indexOf('## Execute')
  if (split < 0) throw Error('Missing router execution section')
  const index = router.slice(0, split)
    .replace('the directory two levels above this source file', 'the project-relative directory `.relay/core`')
    .replace('Read `protocols/trust.md` first.', 'Apply the trust rules below first.')
    .replace('## Choose the route', read('protocols/trust.md') + '\n\n## Choose the route')
    .replace(/workflows\/([a-z-]+)\.md/g, (_, name) =>
      name === 'feature' ? 'Build (below)' : 'compiled/' + name + '.md')
    .replace('Direct commands `trace`', 'Use the Build section below for `build`. Other direct commands `trace`')
    .replace('`debug`, `build`,', '`debug`,')
  for (const path of core.keys()) {
    if (!path.startsWith('workflows/')) continue
    // Keep review and investigation procedures read-only. On writing routes
    // the entry already supplies the shared checks. Retain specialist links.
    const rules = new Set()
    const body = read(path)
      .replaceAll('`protocols/anti-slop.md`', 'the shared inspection')
      .replaceAll('`protocols/implementation-quality.md`', 'the shared quality procedure')
      .replaceAll('`skills/test/SKILL.md`', 'the test matrix')
      .replace(/`(principles\/[a-z-]+\/[a-z-]+\.md)`/g, (_, source) => {
        const [title,,rule,limit] = read(source).split('\n\n')
        if (!rule || !limit) throw Error('Missing decision rule ' + source)
        const name = title.replace(/^# /, '')
        rules.add('## ' + name + '\n\n' + rule + '\n\n' + limit)
        return '“' + name + '” below'
      })
    routes.set(path.replace('workflows/', 'compiled/'), [body,...rules].join('\n\n') + '\n')
  }
  if (!routes.has('compiled/feature.md')) throw Error('Missing feature workflow')
  const build = read('skills/build/SKILL.md').split('## Implementation\n')[1]?.trim()
  if (!build) throw Error('Missing build procedure')
  const entry = [
    index.trim(), read('protocols/writer.md'),
    '## Build', build,
    'The procedure here is complete for ordinary implementation. Use the detailed feature workflow only when a decision needs more context. For multi-role work consult `agents/coordinator.md`. Delegate only when authorized. Never simulate independent review.',
    '',
  ].join('\n\n')
  if (!entry.includes(read('protocols/trust.md')) || !entry.includes('`.relay/core`') ||
      !entry.includes('Use the Build section below') || !entry.includes('Build (below)')) {
    throw Error('Unexpected router format')
  }
  return {entry, routes}
}
