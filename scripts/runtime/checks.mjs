import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execute } from './runner.mjs'
import { assertSnapshot, copySnapshot, safePath } from './workspace.mjs'

// Never execute a package script discovered in the repository. The verifier
// is an operator-supplied argv and receives a disposable copy.
export function verifyCopy(project, state, argv, timeout) {
  const temp = mkdtempSync(join(tmpdir(), 'relay-verify-'))
  const check = join(temp, 'check')
  try {
    copySnapshot(project, check, state)
    execute('verify', argv, check, '', timeout)
    assertSnapshot(check, state)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

export function syntaxChecks(project, chunks) {
  let checked = 0
  for (const path of new Set(chunks.filter(c => ['edit', 'create'].includes(c.kind)).map(c => c.path))) {
    if (!/\.(?:[cm]?js|json)$/.test(path) || /(^|\/)(tsconfig|jsconfig)(\..+)?\.json$/.test(path)) continue
    const input = readFileSync(safePath(project, path), 'utf8')
    if (path.endsWith('.json')) {
      try { JSON.parse(input) } catch { throw new Error('Invalid JSON in ' + JSON.stringify(path)) }
    } else {
      const format = path.endsWith('.cjs') ? 'commonjs' : 'module'
      const result = spawnSync(process.execPath, ['--check', '--input-type=' + format],
        { input, env: {}, timeout: 5000, stdio: 'pipe' })
      if (result.status !== 0) {
        const error = new Error('Syntax check failed in ' + JSON.stringify(path))
        error.invalidSyntax = result.status === 1 && !result.error && /SyntaxError:/.test(result.stderr)
        throw error
      }
    }
    checked++
  }
  return checked
}
