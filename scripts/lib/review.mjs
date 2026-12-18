export const core = ['correctness', 'architecture', 'security', 'performance', 'maintainability', 'testing']
export const modes = ['adaptive', 'quick', 'standard', 'deep', 'focused']

// These are hypotheses for a reviewer to test. A matching term never creates a finding.
const signals = [
  {
    name: 'access-control', pattern: /\b(auth(entication|orization|orize|n|z)?|permissions?|tenant(id)?|rbac|oauth|session|isadmin|canaccess|polic(y|ies))\b|[./]roles?\b|\brole\s*[:=]/i,
    level: 3, reviewers: ['security', 'testing'],
    question: 'Can a denied actor reach the action through another entry point?',
    check: 'Compare permitted and excluded actors against the server guard and resource owner.',
    disproof: 'An earlier mandatory check enforces the same scope for every caller.',
  },
  {
    name: 'payment-integrity', pattern: /\b(payments?|charges?|refunds?|stripe|invoices?|ledger|checkout|billing|currency|amountcents)\b/i,
    level: 3, reviewers: ['testing', 'architecture'],
    question: 'Can one logical transaction produce two durable financial effects?',
    check: 'Trace success followed by a lost acknowledgment and retry using the same operation ID.',
    disproof: 'All attempts share one durable identity enforced at the effect boundary.',
  },
  {
    name: 'delivery-order', pattern: /\b(queues?|workers?|bullmq|webhooks?|retries|retry|kafka|idempoten\w*|mutex|concurren\w*)\b/i,
    level: 2, reviewers: ['testing', 'architecture'],
    question: 'Can a repeated or late event regress a terminal state or repeat an effect?',
    check: 'Trace equal, older and newer events for active and terminal states. Compare identity and effects.',
    disproof: 'An enforced transition guard or ordering contract rules out the proposed schedule.',
  },
  {
    name: 'data-rollout', pattern: /\b(migrations?|migrate|alembic|schema\.prisma|alter table|drop (table|column)|create table)\b/i,
    level: 3, reviewers: ['architecture', 'testing'],
    question: 'Can an old reader or an interrupted migration lose access to existing data?',
    check: 'Compare old and new readers with partially migrated rows and a resumed batch.',
    disproof: 'A proven cutover or backward-compatible intermediate representation covers the window.',
  },
  {
    name: 'api-compatibility', pattern: /\b(api|openapi|graphql|protobuf|proto|endpoints?|controllers?|routes?)\b/i,
    level: 2, reviewers: ['architecture', 'testing'],
    question: 'Can a current client still parse success and error payloads?',
    check: 'Trace one existing caller through both versions, including omitted fields.',
    disproof: 'A versioned boundary or fallback preserves the previous wire format.',
  },
  {
    name: 'query-cost', pattern: /\b(queries|query|findmany|findunique|select|cache|redis|eagerload)\b/i,
    level: 2, reviewers: ['performance'],
    question: 'Does work scale with rows or calls in a newly unbounded way?',
    check: 'Compare query count and cache lifetime for a single item and a page.',
    disproof: 'Batching or an enforced bound prevents the proposed growth.',
  },
  {
    name: 'interaction', pattern: /\.(tsx|jsx|vue|svelte|html)\b|\b(aria|tabindex|onkeydown)\b/i,
    level: 2, reviewers: ['testing'],
    question: 'Can keyboard and assistive technology users still complete the changed action?',
    check: 'Trace focus, accessible name and keyboard activation through the affected state.',
    disproof: 'Native semantics or tested equivalents preserve the interaction.',
  },
  {
    name: 'execution-boundary', pattern: /\.github\/workflows\/|\b(dockerfile|terraform|postinstall|preinstall|jenkinsfile)\b|\.tf$/im,
    level: 3, reviewers: ['security', 'architecture'],
    question: 'Does the change alter which untrusted input can reach a privileged step?',
    check: 'Inspect identities, trigger conditions and artifact provenance without running the workflow.',
    disproof: 'Isolation and least privilege prevent the suspected crossing.',
  },
]
const riskLevels = ['trivial', 'low', 'medium', 'high', 'critical']
const isEditorial = path => /\.(md|mdx|rst|txt)$/i.test(path) && !/(^|\/)(agents|claude|skill)\.md$|(^|\/)\.(relay|claude|codex|cursor)\//i.test(path)

export function plan(changes, { mode = 'adaptive', focus = [] } = {}) {
  if (!modes.includes(mode)) throw new Error('Unknown mode. Choose ' + modes.join(', '))
  const names = [...core, ...signals.map(s => s.name)]
  if (focus.some(name => !names.includes(name))) throw new Error('Unknown focus. Choose ' + names.join(', '))
  if ((mode === 'focused') !== (focus.length > 0)) throw new Error('Use focused mode with --focus <dimensions>.')
  const relevant = changes.filter(c => !isEditorial(c.path))
  const gaps = changes.filter(c => c.text == null).map(c => c.path)
  const reviewers = new Set(['correctness'])
  let level = relevant.length ? 1 : 0
  if (relevant.length) reviewers.add('testing')
  const reasons = []
  if (gaps.length || relevant.length >= 8) {
    level = 2
    reasons.push(gaps.length ? 'Incomplete content scan' : 'Broad change')
  }
  const specialists = []
  for (const { pattern, level: rank, reviewers: roles, ...brief } of signals) {
    const matches = relevant.filter(({ path, text }) => {
      const input = path + '\n' + (text || '')
      return pattern.test(input) || pattern.test(input.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'))
    })
    const paths = matches.map(c => c.path)
    if (!paths.length && !focus.includes(brief.name)) continue
    if (paths.length) {
      reasons.push(brief.name)
      level = Math.max(level, rank)
      for (const role of roles) reviewers.add(role)
      if (brief.name === 'delivery-order' && matches.some(c =>
        /\b(bullmq|webhooks?|retries|retry|kafka|idempoten\w*|mutex|concurren\w*|ack|acknowledge|enqueue|transaction)\b/i.test(c.path + ' ' + c.text))) {
        level = Math.max(level, 3)
        brief.check = 'Trace overlapping attempts and interruption between the effect and acknowledgment. Check repeated and late delivery.'
      }
    }
    specialists.push({ ...brief, paths: paths.length ? paths : changes.map(c => c.path),
      permission: 'read-only', evidence: 'Cite anchor, reachable trigger, contract, counterevidence and gaps.' })
  }
  if (level === 3 && relevant.some(c => /\bdrop\s+(table|column)\b/i.test(c.text))) {
    level = 4
    reasons.push('Potential irreversible data loss')
  }
  if (level >= 2) reviewers.add('architecture')
  if (relevant.length >= 8) reviewers.add('maintainability')
  const broad = mode === 'deep' || level === 4
  const selected = mode === 'focused' ? core.filter(n => focus.includes(n)) : broad ? core : [...reviewers]
  return {
    mode, risk: changes.length ? riskLevels[level] : 'none', reasons,
    core: changes.length ? selected : [],
    specialists: changes.length ? specialists.filter(s => mode !== 'focused' || focus.includes(s.name)) : [],
    execution: mode === 'quick' ? 'Combine selected questions in one pass.' : 'Use authorized independent roles or disclose sequential passes.',
    contentNotScanned: gaps,
  }
}
