import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDocumentation } from './changes.mjs'
import { measured } from './performance.mjs'
import { command, executeAsync } from './runner.mjs'
import { techniques } from './validation.mjs'
import { assertSnapshot, copySnapshot, digest } from './workspace.mjs'

const object = v => !!v && typeof v === 'object' && !Array.isArray(v)
const duration = v => Number.isSafeInteger(v) && v > 0 && v <= 30000

// Only operator configuration can enable an executable. Do not import
// repository plugins, discover package scripts or parse commands from prompts.
export function validationPolicy(env = process.env) {
  const budgetMs = Number(env.RELAY_VALIDATION_BUDGET_MS ?? 30000)
  if (!duration(budgetMs)) throw Error('Invalid RELAY_VALIDATION_BUDGET_MS')
  let config
  try { config = JSON.parse(env.RELAY_VALIDATORS ?? '{}') } catch { throw Error('Invalid RELAY_VALIDATORS JSON') }
  if (!object(config)) throw Error('Invalid RELAY_VALIDATORS')
  const adapters = {}
  for (const [name, value] of Object.entries(config)) {
    if (!Object.hasOwn(techniques,name) || !object(value) ||
        Object.keys(value).some(k => !['argv','costMs','languages','frameworks','workspace','required'].includes(k)) ||
        ['workspace','required'].some(k => k in value && typeof value[k] !== 'boolean') ||
        ('costMs' in value && !duration(value.costMs)) ||
        ['languages','frameworks'].some(k => k in value && (!Array.isArray(value[k]) || !value[k].length ||
          value[k].some(v => typeof v !== 'string' || !v.trim()))) ||
        (!('argv' in value) && !value.required)) throw Error('Invalid RELAY_VALIDATORS entry')
    const argv = 'argv' in value ? command(JSON.stringify(value.argv),'verify') : undefined
    adapters[name] = { ...value, argv, costMs:value.costMs ?? 2000 }
  }
  return { adapters, budgetMs }
}

export function needsWorkspace(plan, policy) {
  return plan?.adapters.some(a => a.status === 'planned' && policy.adapters[a.technique].workspace)
}

function parseReceipt(output, request) {
  const { runId, technique, changes } = request
  const ids = new Set(changes.map(c => c.id))
  const receipt = JSON.parse(output)
  if (!object(receipt) || receipt.runId !== runId || receipt.technique !== technique ||
      !['passed','failed','unknown'].includes(receipt.status) ||
      !Array.isArray(receipt.reviewed) || receipt.reviewed.length !== ids.size ||
      !receipt.reviewed.every(id => ids.delete(id))) throw Error('Invalid validator receipt')
  const { status, evidence } = receipt
  if (status === 'unknown') return { status }
  // Persist a fingerprint, never solver logs, source, examples or claims.
  if (!object(evidence) || typeof evidence.scope !== 'string' || !evidence.scope.trim() ||
      typeof evidence.result !== 'string' || !evidence.result.trim() ||
      (techniques[technique].startsWith('testing/') && (!Number.isSafeInteger(evidence.cases) || evidence.cases < 1)) ||
      (techniques[technique].startsWith('formal/') && (typeof evidence.property !== 'string' || !evidence.property.trim()))) {
    throw Error('Missing validator evidence')
  }
  return { status, evidenceHash:digest(JSON.stringify(evidence)),
    ...(techniques[technique].startsWith('testing/') ? { cases:evidence.cases } : {}) }
}

async function executeCheck({project,state,changes,plan,policy,deadline}, step) {
  const { technique } = step
  const { argv, workspace } = policy.adapters[technique]
  const request = { runId:randomUUID(), technique, changes, invariants:plan.invariants }
  const dir = mkdtempSync(join(tmpdir(),'relay-validation-'))
  try {
    const cwd = workspace ? join(dir,'candidate') : dir
    if (workspace) copySnapshot(project,cwd,state)
    const remaining = Math.floor(deadline - performance.now())
    if (remaining <= 0) throw Error('Validation budget exhausted')
    const output = await executeAsync('validator',argv,cwd,JSON.stringify(request),remaining)
    if (workspace) assertSnapshot(cwd,state)
    if (performance.now() > deadline) throw Error('Validation budget exhausted')
    Object.assign(step,parseReceipt(output,request))
  } catch {
    step.status = 'error'
  } finally {
    rmSync(dir,{ recursive:true, force:true })
  }
}

export function validationSummary(plan) {
  if (!plan) return ''
  const outcomes = plan.adapters.map(s => s.technique + ' ' + s.status)
  return ' Validation strategy ' + plan.strategy + '.' + (outcomes.length ? ' ' + outcomes.join(', ') + '.' : '')
}

export async function runValidators({project,state,chunks,plan,policy,timeout,parallel,evidence,fresh}) {
  if (!plan) return
  const changes = chunks.filter(c => !isDocumentation(c.path))
    .map(({id,path,kind,start,text,removed}) => ({id,path,kind,start,text,removed}))
  if (!changes.length) return
  evidence.validation = plan
  if (plan.adapters.some(a => a.required && a.status !== 'planned')) {
    throw Error('Validation blocked.' + validationSummary(plan))
  }
  const planned = plan.adapters.filter(a => a.status === 'planned')
  if (planned.length) {
    await measured(evidence,'validation',async () => {
      const deadline = performance.now() + Math.min(policy.budgetMs, timeout)
      const context = {project,state,changes,plan,policy,deadline}
      async function worker() {
        while (planned.length) await executeCheck(context,planned.shift())
      }
      const results = await Promise.allSettled(parallel ? [worker(),worker()] : [worker()])
      fresh()
      if (results.some(r => r.status === 'rejected')) throw Error('Validator execution incomplete')
    })
  }
  if (plan.adapters.some(a => (a.required && a.status !== 'passed') || ['error','failed'].includes(a.status))) {
    throw Error('Validation blocked.' + validationSummary(plan))
  }
}
