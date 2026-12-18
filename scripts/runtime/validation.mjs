import { inventory } from '../lib/repository.mjs'
import { isDocumentation } from './changes.mjs'
import { contextBudget } from './engineering.mjs'

// Only these capabilities can have an operator adapter. Built-in gates
// cannot be replaced by a command or by a choice of strategy.
export const techniques = {
  'design-by-contract': 'formal/contracts',
  'static-analysis': 'analysis/static-analysis',
  'property-based-testing': 'testing/property-based',
  'differential-testing': 'testing/differential',
  'metamorphic-testing': 'testing/metamorphic',
  'fuzz-testing': 'testing/fuzz',
  'symbolic-execution': 'analysis/symbolic-execution',
  'abstract-interpretation': 'analysis/abstract-interpretation',
  'model-checking': 'formal/model-checking',
  'smt-solving': 'formal/smt-solving',
  'formal-verification': 'formal/formal-verification',
}

const routes = [
  ['code-review', /^(review|inspect)\b/],
  ['investigation', /^(context|explain|trace|impact|risk|verify|plan|investigate|investigation)\b/],
  ['migration', /\b(migrat\w*|migra\w+|backfill)\b/],
  ['refactoring', /\b(refactor\w*|refator\w*|simplify)\b/],
  ['bugfix', /\b(debug|fix|bugfix|regression|corrig\w*|consert\w*)\b/],
  ['performance', /\b(performance|optimi[sz]\w*|benchmark|latency|otimiz\w*)\b/],
  ['prototype', /\b(prototype|prototipo)\b/],
  ['delivery', /^(ship|release|delivery)\b/],
  ['autonomous', /^(autonomous|unattended)\b/],
]
const domains = {
  payments: /\b(payments?|pagamentos?|transfers?|transferencias?|transferir|ledger|refund\w*|reembols\w*|saldo\w*|debit\w*|credit\w*|currency|invoice\w*)\b/,
  access: /\b(auth\w*|autoriza\w*|tenants?|roles?|permiss\w*|credentials?|security|seguranca)\b/,
  distributed: /\b(distribut\w*|distribuid\w*|consensus|replica\w*|quorum|eventual consistency|saga|deadlock)\b/,
  concurrency: /\b(concurr\w*|concorr\w*|parallel|workers?|queues?|filas?|retries|retry|idempoten\w*|atomic\w*|races?)\b/,
  persistence: /\b(crud|transactions?|transacoes|database|persist\w*|rollback|migrat\w*|sql)\b/,
  parsing: /\b(pars\w*|decod\w*|deserializ\w*|protocol|serializ\w*|untrusted|codec|binary)\b/,
  computation: /\b(sort\w*|algorithm\w*|algoritm\w*|round\w*|aggregat\w*|calcul\w*|constraints?|intervals?|scheduler|solver|overflow|invariants?|invariantes?)\b/,
  interface: /\b(ui|layout|styles?|css|scss|color|colour|button|botao|tailwind|html|tsx|jsx)\b/,
}

function normalize(text) {
  return text.normalize('NFD').replace(/\p{Mark}/gu, '').replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll('_',' ').toLowerCase()
}

function stack(context, paths) {
  const names = [...(context.tooling ?? []), ...(context.examples?.manifests ?? [])].join(' ')
  const frameworks = ['vitest','jest','pytest','eslint','ruff','tsconfig'].filter(n => names.toLowerCase().includes(n))
  const languages = Object.keys(paths.length ? inventory(paths).languagesByFileCount : context.languages ?? {})
  return { languages, frameworks }
}

// Text and filenames can select questions. They never supply argv, budgets,
// permissions or evidence. Recompute from the surviving edits at the gate.
export function planValidation(context, changes = [], policy = { adapters:{}, budgetMs:30000 }) {
  const goal = normalize(context.goal ?? '').replace(/^[/$]relay\s+/, '')
  const workflow = routes.find(([,pattern]) => pattern.test(goal))?.[0] ?? 'feature'
  const code = changes.filter(c => !isDocumentation(c.path))
  const paths = [...new Set(code.map(c => c.path))]
  const signal = [goal, ...paths, ...code.map(c => (c.text ?? '').slice(0, 8192))].map(normalize).join(' ')
  const risks = Object.keys(domains).filter(name => domains[name].test(signal))
  const has = (...names) => names.some(n => risks.includes(n))
  const { languages, frameworks } = stack(context, paths)
  const complexity = contextBudget(context, code)
  const critical = has('payments','access','distributed') || /\b(migrat\w*|drop table)\b/.test(signal) ||
    workflow === 'migration' || complexity === 'critical'
  const advanced = has('concurrency','parsing','computation') || complexity === 'complex' || workflow === 'refactoring' ||
    /\b(property[- ]based|testes? de propriedade\w*|state machine|maquina de estados)\b/.test(goal)
  const minimal = has('interface') && risks.length === 1 && paths.length <= 2 && !advanced && !critical
  const strategy = critical ? 'critical' : advanced ? 'advanced' : minimal ? 'minimal' : 'standard'
  const principles = context.principles.map(p => p.name)
  const invariants = new Set()
  if (has('payments')) {
    if (/\b(transfer\w*|ledger|saldo\w*)\b/.test(signal)) {
      for (const i of ['conservation-of-balance','non-negative-balance','atomic-transfer']) invariants.add(i)
    } else invariants.add('amount-accuracy')
    invariants.add('idempotency')
  }
  if (has('access')) invariants.add('isolation-on-denial')
  if (has('distributed','concurrency')) invariants.add('safe-repetition')
  if (has('persistence') || workflow === 'migration') invariants.add('consistent-state')
  if (has('parsing')) invariants.add('reject-invalid-input')
  if (workflow === 'refactoring' || workflow === 'performance') invariants.add('observable-equivalence')
  if (!invariants.size) invariants.add('preserve-caller-contract')

  const readOnly = !changes.some(c => c.kind) && ['code-review','investigation'].includes(workflow)
  const facts = { workflow, readOnly, strategy, complexity, risks, languages, frameworks, files:paths.length,
    principles, invariants:[...invariants], budgetMs:policy.budgetMs }
  if (readOnly) return { ...facts, validation:{
    before:['intent-verification'], during:[], after:workflow === 'code-review' ? ['adversarial-review'] : [], advanced:[],
  }, adapters:[], estimatedMs:0 }

  const before = ['intent-verification','invariant-driven-implementation']
  const during = ['static-analysis']
  const after = ['anti-slop','implementation-quality','independent-code-review','test-effectiveness']
  const extra = []
  if (!minimal) {
    before.push('design-by-contract')
    after.push('mutation-testing')
  }
  if (advanced || critical) {
    after.push('adversarial-review')
    during.push('property-based-testing')
  }
  if (has('payments') || ['refactoring','performance','migration'].includes(workflow) || /\bdifferential\b/.test(goal)) during.push('differential-testing')
  if (has('payments','computation') || /\bmetamorphic\b/.test(goal)) during.push('metamorphic-testing')
  if (has('distributed','parsing') || /\bfuzz\w*\b/.test(goal)) during.push('fuzz-testing')
  if (has('access') || /\bsymbolic execution\b/.test(goal)) extra.push('symbolic-execution')
  if (/\b(overflow|pointer|ponteiro|memory|memoria|abstract interpretation)\b/.test(signal)) extra.push('abstract-interpretation')
  if (has('distributed') || /\b(model checking|state machine|deadlock)\b/.test(signal)) extra.push('model-checking')
  if (has('payments') || /\b(smt|constraints?|solver)\b/.test(signal)) extra.push('smt-solving')
  if (/\b(formal verification|verificacao formal|formal proof|prova formal)\b/.test(goal)) extra.push('formal-verification')
  const validation = { before, during, after, advanced:extra }
  return { ...facts, validation, ...schedule(validation, policy, languages, frameworks) }
}

function schedule(validation, policy, languages, frameworks) {
  const selected = new Set(Object.values(validation).flat())
  const adapters = []
  let estimatedMs = 0
  for (const name of Object.keys(techniques).sort((a,b) =>
    Number(!!policy.adapters[b]?.required) - Number(!!policy.adapters[a]?.required))) {
    const adapter = policy.adapters[name]
    const required = !!adapter?.required
    if (!selected.has(name)) {
      if (!required) continue
      if (name === 'design-by-contract') validation.before.push(name)
      else if (techniques[name].startsWith('testing/')) validation.during.push(name)
      else validation.advanced.push(name)
    }
    // The contract is a design step. Syntax checks have their own evidence.
    if (!adapter && ['design-by-contract','static-analysis'].includes(name)) continue
    let status = 'planned'
    if (!adapter?.argv) status = 'unavailable'
    else if ((adapter.languages && !languages.some(l => adapter.languages.includes(l))) ||
        (adapter.frameworks && !frameworks.some(f => adapter.frameworks.includes(f)))) status = 'incompatible'
    else if (estimatedMs + adapter.costMs > policy.budgetMs) status = 'over-budget'
    else estimatedMs += adapter.costMs
    adapters.push({ technique:name, required, status })
  }
  return { adapters, estimatedMs }
}

export function validationHint(plan) {
  if (plan.readOnly) return ''
  const active = plan.adapters.filter(a => a.status === 'planned').map(a => a.technique)
  const tests = plan.validation.during.filter(t => t.endsWith('-testing'))
  return 'Validation plan (' + plan.strategy + '). Confirm applicable invariants before editing — ' +
    plan.invariants.join(', ') + '. Check both success and failure.' +
    (tests.length ? ' Consider ' + tests.join(', ') + ' where the contract permits.' : '') +
    (active.length ? ' Configured checks — ' + active.join(', ') + '.' : '')
}
