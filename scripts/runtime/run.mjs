import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { changes, applyReplacements } from './changes.mjs'
import { command, execute } from './runner.mjs'
import { verifyCopy, syntaxChecks } from './checks.mjs'
import { engineering, intent, guidance } from './engineering.mjs'
import { executionOptions, measured, timed, timer } from './performance.mjs'
import { correction, reviewBatch } from './pipeline.mjs'
import { planValidation, validationHint } from './validation.mjs'
import { runValidators, validationPolicy } from './validators.mjs'
import { applyPatch, assertSnapshot, copySnapshot, digest, patchFor, projectPaths, snapshot } from './workspace.mjs'

export const help = `Usage: node scripts/relay.mjs run --writer COMMAND --reviewer COMMAND --verify COMMAND
  [--task TEXT] [--project DIR] [--file PATH ...] [--apply] [--rounds 2] [--timeout 120000]
  [--quality-reviewer COMMAND|off] [--test-reviewer COMMAND|off] [--no-mutations]

COMMAND is a JSON array of argv strings. Writer and reviewer also accept
codex or claude. Built-in writers require --task. Use only trusted commands.
The writer edits a disposable project copy. The reviewer receives JSON on
stdin in an empty directory. Verification must exit zero on each candidate.
By default only a verified patch is delivered. --apply also updates the project.`

function integer(value, max, flag) {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new Error('Invalid --' + flag)
  return n
}

function options(args) {
  const { values } = parseArgs({ args, options: {
    project: { type: 'string', default: process.cwd() }, file: { type: 'string', multiple: true },
    writer: { type: 'string' }, reviewer: { type: 'string' }, verify: { type: 'string' },
    task: { type: 'string', default: '' }, apply: { type: 'boolean', default: false },
    'quality-reviewer': { type: 'string' },
    'test-reviewer': { type: 'string' }, 'no-mutations': { type: 'boolean' },
    rounds: { type: 'string', default: '2' }, timeout: { type: 'string', default: '120000' },
  } })
  const native = ['codex', 'claude'].includes(values.writer)
  const assessor = values['quality-reviewer'] ??
    (native && ['codex', 'claude'].includes(values.reviewer) ? values.reviewer : 'off')
  const tester = values['test-reviewer'] ?? assessor
  if (tester !== 'off' && assessor === 'off') throw Error('Test review requires --quality-reviewer')
  if ((native || assessor !== 'off') && !values.task.trim()) throw new Error('Missing --task')
  const commands = {antiSlop:values.reviewer,quality:assessor === 'off' ? null : assessor,
    effectiveness:tester === 'off' ? null : tester}
  for (const name of Object.values(commands)) if (name !== null) command(name,'reviewer')
  return {
    project: realpathSync(values.project), files: values.file, task: values.task, apply: values.apply,
    writer: command(values.writer, 'writer'), commands, settings:executionOptions(Object.values(commands)),
    native, assessor:commands.quality,
    tester:commands.effectiveness, mutate: !values['no-mutations'],
    verify: command(values.verify, 'verify'), rounds: integer(values.rounds, 5, 'rounds'),
    timeout: integer(values.timeout, 3600000, 'timeout'),
  }
}

// Only the parent can advance a run. No prior receipts or writer claims are inputs.
export async function run(args) {
  const result = { taskId: randomUUID(), status: 'blocked', rounds: [] }
  const finish = timer(result,'total')
  const dir = mkdtempSync(join(tmpdir(), 'relay-task-'))
  try {
    const config = options(args)
    const policy = validationPolicy()
    const { project, files } = config
    const scope = files || projectPaths(project)
    const baseline = snapshot(project, scope)
    result.baselineHash = baseline.hash
    const before = join(dir, 'before')
    const work = join(dir, 'work')
    copySnapshot(project, before, baseline)
    copySnapshot(before, work, baseline)
    const memo = {}
    const context = chunks => engineering(project, intent(config.task), chunks, scope, memo)
    const first = config.assessor && context([])
    const initial = first ? guidance(first, !!config.tester, undefined, undefined,
      validationHint(planValidation(first,[],policy))) + '\n\n' : ''
    timed(result,'writer',() => execute('writer', config.writer, work, initial + config.task, config.timeout))

    let previous
    const rejected = new Set()
    for (let round = 0; round <= config.rounds; round++) {
      const candidate = snapshot(work)
      if (files && [...candidate.files.keys()].some(path => !files.includes(path))) {
        throw new Error('Writer exceeded the allowed file list')
      }
      const paths = [...new Set([...scope, ...candidate.files.keys()])]
      const fresh = () => {
        assertSnapshot(project, baseline, paths)
        assertSnapshot(before, baseline)
        assertSnapshot(work, candidate)
      }
      fresh()
      if (candidate.hash === baseline.hash) return { ...result, status: 'unchanged' }
      const chunks = changes(dir)
      if (!chunks.length) throw new Error('Unattributed task changes')
      const hash = digest(baseline.hash + candidate.hash)
      if (rejected.has(hash)) throw Error('Unchanged rejected candidate. A correction requires a new change.')
      const evidence = { hash, fragments: chunks.length, verification: 'pending', inspection: 'not run' }
      result.rounds.push(evidence)
      const current = config.assessor ? context(chunks) : null
      const plan = planValidation(current ?? context(chunks),chunks,policy)
      if (config.assessor) evidence.syntaxFiles = timed(evidence,'syntax',() => syntaxChecks(work, chunks))
      timed(evidence,'verify',() => verifyCopy(work,candidate,config.verify,config.timeout))
      fresh()
      evidence.verification = 'passed'
      await runValidators({project:work,state:candidate,chunks,plan,policy,timeout:config.timeout,
        parallel:config.settings.parallel,evidence,fresh})
      evidence.inspection = 'pending'
      const batch = await measured(evidence,'reviews',() => reviewBatch({
        project:work, state:candidate, chunks, context:current,
        checks:{verification:'passed',syntaxFiles:evidence.syntaxFiles},
        settings:config.settings,commands:config.commands,verifier:config.verify,verify:config.mutate ? config.verify : null,
        timeout:config.timeout, fresh, evidence, previous,
      }))
      previous = batch.cache
      const { findings } = batch.inspection
      if (findings.length) {
        rejected.add(hash)
        evidence.inspection = 'changes-requested'
        if (round === config.rounds || findings.some(f => !('replacement' in f))) {
          result.unresolved = batch.findings.map(({ id, reason }) => ({ path: chunks[Number(id) - 1].path, id, reason }))
          throw new Error('Unresolved findings or cleanup limit reached')
        }
        applyReplacements(work, chunks, findings)
        continue
      }
      evidence.inspection = 'passed'
      if (config.assessor) {
        const {assessment:quality, tests} = batch
        if (!quality.passed || tests && !tests.passed) {
          rejected.add(hash)
          const issues = batch.findings.map(({ id, dimension = 'testing', reason }) =>
            ({ id, path: chunks[Number(id) - 1].path, dimension, reason: reason.slice(0, 500) }))
          if (!config.native || round === config.rounds || quality.unknown.length) {
            result.unresolved = issues
            throw new Error((quality.passed ? 'Test effectiveness' : 'Implementation quality') + ' review failed or inconclusive')
          }
          const feedback = correction(chunks, batch, { verification: evidence.verification })
          timed(evidence,'correction',() => execute('writer',config.writer,work,
            guidance(current,!!config.tester,undefined,undefined,validationHint(plan)) +
              '\n' + config.task + '\n' + feedback,config.timeout))
          continue
        }
        evidence.verification = 'pending'
        timed(evidence,'finalVerify',() => verifyCopy(work,candidate,config.verify,config.timeout))
        fresh()
        if (JSON.stringify(current) !== JSON.stringify(context(chunks))) throw new Error('Stale engineering context')
        evidence.verification = 'passed'
      }
      const patch = patchFor(dir)
      if (!patch.length) throw new Error('Missing delivery patch')
      fresh()
      const output = mkdtempSync(join(tmpdir(), 'relay-delivery-'))
      const path = join(output, 'changes.patch')
      try {
        writeFileSync(path, patch, { flag: 'wx', mode: 0o600 })
        const replay = join(dir, 'replay')
        copySnapshot(before, replay, baseline)
        applyPatch(replay, path)
        assertSnapshot(replay, candidate)
        fresh()
        if (config.apply) {
          applyPatch(project, path)
          assertSnapshot(project, candidate, paths)
        }
        return { ...result, status: 'passed', changesetHash: hash, patchHash: digest(patch),
          patch: path, applied: config.apply }
      } catch (error) {
        rmSync(output, { recursive: true, force: true })
        throw error
      }
    }
    throw new Error('No approved changeset')
  } catch (error) {
    const last = result.rounds.at(-1)
    if (last?.verification === 'pending') last.verification = 'failed'
    else if (last?.inspection === 'pending') last.inspection = 'failed'
    return { ...result, error: error.message }
  } finally {
    rmSync(dir, { recursive: true, force: true })
    finish()
  }
}
