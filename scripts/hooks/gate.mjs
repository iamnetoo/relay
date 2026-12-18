import { command } from '../runtime/runner.mjs'
import { assertSnapshot, digest, projectPaths, snapshot } from '../runtime/workspace.mjs'
import { engineering } from '../runtime/engineering.mjs'
import { syntaxChecks, verifyCopy } from '../runtime/checks.mjs'
import { executionOptions, measured, timed } from '../runtime/performance.mjs'
import { correction, reviewBatch } from '../runtime/pipeline.mjs'
import { planValidation } from '../runtime/validation.mjs'
import { needsWorkspace, runValidators, validationPolicy } from '../runtime/validators.mjs'
import { fresh, scope } from './task.mjs'

export async function evaluate(project, task, options, evidence) {
  const { reviewer, assessor, verifier, quality, tester, mutate } = options
  const { chunks, gap } = scope(project, task)
  evidence.fragments = chunks.length
  evidence.gap = Boolean(gap)
  if (gap) evidence.scopeIssue = gap
  if (!chunks.length) return { issue: gap }
  const memo = task.repository ??= {}
  const getContext = () => {
    const hits = memo.hits ?? 0
    const current = engineering(project, task.goal, chunks, undefined, memo)
    evidence.contextHits = (evidence.contextHits ?? 0) + (memo.hits ?? 0) - hits
    return current
  }
  const context = quality && !gap ? getContext() : null
  const policy = !gap && (quality || process.env.RELAY_VALIDATORS !== undefined) ? validationPolicy() : null
  const plan = policy && planValidation(context ?? getContext(),chunks,policy)
  const verify = context && verifier ? command(verifier,'verify') : null
  const inputs = (verify || needsWorkspace(plan,policy)) ? snapshot(project, projectPaths(project)) : null
  const commands = {antiSlop:reviewer,quality:context && assessor,effectiveness:context && tester !== 'off' && tester}
  const settings = executionOptions(Object.values(commands))
  const signature = digest(JSON.stringify([options,settings,chunks,context,inputs?.hash,policy,plan]))
  const external = plan?.adapters.some(a => a.status === 'planned')
  if (!gap && !external && task.approved === signature) {
    evidence.cache = {mode:'approved'}
    return {}
  }
  if (!gap && task.rejected?.signature === signature) {
    evidence.cache = {mode:'rejected'}
    return { issue: task.rejected.issue }
  }
  const ensureFresh = () => {
    if (!fresh(project, task.files)) throw new Error('The result changed during inspection.')
    if (inputs) assertSnapshot(project, inputs, projectPaths(project))
    if (context && JSON.stringify(getContext()) !== JSON.stringify(context)) {
      throw new Error('Engineering context changed during inspection.')
    }
  }
  const checks = {}
  if (context) {
    if (!task.guidance) throw new Error('Missing engineering context before editing.')
    evidence.quality = 'pending'
    evidence.principles = context.principles.map(p => p.name)
    checks.syntaxFiles = timed(evidence,'syntax',() => syntaxChecks(project, chunks))
    checks.verification = 'not run'
    if (verify) {
      timed(evidence,'verify',() => verifyCopy(project, inputs, verify, 30000))
      checks.verification = 'passed'
      checks.scope = options.verificationScope
    }
    evidence.checks = { syntaxFiles: checks.syntaxFiles, verification: checks.verification }
    ensureFresh()
  }
  await runValidators({project,state:inputs,chunks,plan,policy,timeout:30000,parallel:settings.parallel,evidence,fresh:ensureFresh})
  if (external && task.approved === signature) {
    evidence.cache = {mode:'approved'}
    return {}
  }

  const result = await measured(evidence,'reviews',() => reviewBatch({
    project,state:inputs,chunks,context,checks,settings,commands,contract:options.testContract,verifier,
    verify:mutate ? verify : null,
    previous:task.rejected?.cache,timeout:120000,fresh:gap ? () => {} : ensureFresh,evidence,
  }))
  if (result.findings.length || result.unknown.length) {
    const issue = [
      gap,
      result.unknown.length ? 'Quality review inconclusive for ' + result.unknown.join(', ') : '',
      result.tests && !result.tests.passed ? 'Strengthen the regression tests within this task.' : '',
      result.findings.length ? correction(chunks, result, checks) : '',
    ].filter(Boolean).join(' ')
    return { issue, rejected:gap ? undefined : {signature,issue,cache:result.cache} }
  }
  if (gap) return { issue: gap }
  if (context) {
    if (verify) timed(evidence,'finalVerify',() => verifyCopy(project,inputs,verify,30000))
    ensureFresh()
    evidence.finalVerification = verify ? 'passed' : 'confirmed hashes'
  }
  return { receipt: signature }
}
