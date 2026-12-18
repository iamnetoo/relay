// Fixed prompts only. Match signals locally without echoing project text.
const families = [
  [/interval|window|overlap|calendar|janela|intervalo/i, 'Intervals: nested, touching, clipped, unordered, simultaneous endpoints. Prove each independently overlapping source stays effective until the last ends.'],
  [/amount|sum|aggregat|inventory|capacity|balance|total|group|saldo|capacidade/i, 'Aggregation: missing or duplicated contribution, partial versus full, one extreme legal item versus many smaller ones crossing the same limit. Isolate each effect from other exclusions.'],
  [/snapshot|cursor|page|pagination|pagin/i, 'Pagination: frozen view versus live data, absent anchor, resume strictly within ties, exact end and one more.'],
  [/order|sort|priority|rank|determin|ordem|tie\b/i, 'Order: permute inputs, separate each tie breaker, distinguish lexical and numeric order.'],
  [/retry|repeat|state|event|refund|revers|transition|estado|evento|repet/i, 'State: trace rejected, repeated and conflicting operations through later successes and reversals. Assert final effects and error precedence.'],
  [/concurr|async|parallel|worker|race|concorr/i, 'Concurrency: lost update, stale read, duplicate delivery and reversed completion order.'],
  [/dependenc|cycle|graph|solver|dependên/i, 'Dependencies: repeated constraints, shared nodes, legal and impossible cycles, branch rollback, global versus greedy choices and independent tie breakers.'],
  [/auth|tenant|owner|permission|isolation|isolamento|permiss/i, 'Access: same identity across boundaries, denied operation without side effects, legitimate neighbor.'],
]

export const limits = { local:150, module:300, complex:500, critical:800 }

export function design(goal, level, rule, seen) {
  // Conservative estimate for these fixed English strings. No external tokenizer.
  const limit = limits[level] * 3
  const selected = []
  for (const [pattern, hint] of families) {
    if (!pattern.test(goal) || seen?.includes(hint)) continue
    if ([rule,...selected,hint].join('\n').length <= limit) selected.push(hint)
  }
  return [rule,...selected]
}
