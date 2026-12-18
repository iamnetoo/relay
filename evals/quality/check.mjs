// This file is shared with the synthetic projects. It contains no held-out inputs.
import { spawnSync } from 'node:child_process'
import { readFileSync, lstatSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'

// Only JSON crosses the process boundary. No project import, host callback,
// expected value or inherited environment is available to the candidate.
async function worker() {
  const { createContext, SourceTextModule, runInContext } = require('node:vm')
  const { source, inputs } = JSON.parse(require('node:fs').readFileSync(0, 'utf8'))
  const context = createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } })
  const mod = new SourceTextModule(source, { context })
  await mod.link(() => { throw Error('Only standalone modules are supported') })
  await mod.evaluate({ timeout: 500 })
  if (typeof mod.namespace.default !== 'function') throw Error('Expected a default function')
  context.applyCase = mod.namespace.default
  const results = inputs.map(value => {
    context.payload = JSON.stringify(value)
    try {
      const text = runInContext('(() => { const input = JSON.parse(payload); const output = applyCase(input); return JSON.stringify({input,output}) })()',
        context, { timeout: 300 })
      if (typeof text === 'string' && text.length < 65536) return JSON.parse(text)
    } catch {}
    return null
  })
  process.stdout.write(JSON.stringify(results))
}

export function runCases(source, inputs) {
  const permissions = process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission'
  const child = spawnSync(process.execPath, [permissions, '--experimental-vm-modules', '--max-old-space-size=64',
    '--no-warnings', '-e', '(' + worker.toString() + ')().catch(() => process.exit(1))'], {
    input: JSON.stringify({ source, inputs }), encoding: 'utf8', env: {}, stdio: 'pipe',
    timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024,
  })
  if (child.error && !['ETIMEDOUT','ENOBUFS'].includes(child.error.code)) throw child.error
  if (child.status !== 0) return inputs.map(() => null)
  const rows = JSON.parse(child.stdout)
  return inputs.map((input, i) => {
    const row = rows[i]
    return row && Object.hasOwn(row, 'output') && isDeepStrictEqual(input, row.input) ? row.output : null
  })
}

function load(path, max) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > max) throw Error('Unsupported ' + path)
  return readFileSync(path, 'utf8')
}

export function check() {
  const { file, examples } = JSON.parse(load('public.json', 16384))
  const source = load(file, 32768)
  const added = JSON.parse(load('cases.json', 32768))
  if (!Array.isArray(added) || !added.length || added.length > 24) throw Error('Expected 1 to 24 new examples')
  const tests = [...examples, ...added]
  const outputs = runCases(source, tests.map(t => t.input))
  for (const [i, { expect }] of tests.entries()) {
    if (outputs[i] === null || !isDeepStrictEqual(outputs[i], expect)) {
      console.error('Failed case', i + 1, 'actual', outputs[i], 'expected', expect)
      process.exitCode = 1
    }
  }
  if (!process.exitCode) console.log(tests.length, 'examples passed')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) check()
