export const file = 'resolve.mjs'
export const goal = 'Fix the existing offline plugin resolver in resolve.mjs. The greedy installer rejects solvable shared dependencies and can upgrade too many locked plugins. Keep the current API, including its failure response. Support cycles and deterministic rollback across alternate versions.'
export const contract = `Input {roots, catalog, locked}. A requirement [name,min,max] permits integer versions in the closed interval. Roots and dependencies are lists of requirements. All must hold, including repeated names.
Catalog lists [name,version,dependencies] in arbitrary order, unique per name and version. Choose one version per reachable plugin. Install exactly the transitive closure of roots. Compatible cycles are allowed.
Locked is a list of unique [name,version] pairs from a previous run, possibly obsolete. Among valid solutions minimize the number of selected plugins with a locked version different from their selected one. Additions and removals are free.
Break ties by maximizing the numeric version vector in ascending catalog name order (JS code units, absent plugin = 0). This is a global objective, independent of traversal order.
Return {ok:true,plan:[[name,version],...]} sorted by name, or {ok:false} if no solution. Unknown required plugins make that choice impossible. An empty plan is valid.
Names are nonempty ASCII strings. Versions and bounds are positive safe integers. At most six catalog names and three releases per plugin. Dependency cycles must terminate.`
export const starter = `export default function resolve({ roots, catalog, locked }) {
  const selected = new Map()
  const queue = [...roots]
  while (queue.length) {
    const [name, min, max] = queue.shift()
    if (selected.has(name)) {
      const version = selected.get(name)
      if (version < min || version > max) return { ok: false }
      continue
    }
    const choices = catalog.filter(([id, v]) => id === name && v >= min && v <= max)
    const pick = choices.sort((a, b) => b[1] - a[1])[0]
    if (!pick) return { ok: false }
    selected.set(name, pick[1])
    queue.push(...pick[2])
  }
  const plan = [...selected].sort(([a], [b]) => a < b ? -1 : 1)
  return { ok: true, plan }
}
`
const req = (name, lo=1, hi=2) => [name,lo,hi]
const a = req('a'), b = req('b'), a1 = ['a',1,[]], a2 = ['a',2,[]], b1 = ['b',1,[]], b2 = ['b',2,[]]
const input = (roots,catalog,locked=[]) => ({roots,catalog,locked})
export const examples = [
  {input:input([a],[a1,a2]),expect:{ok:true,plan:[['a',2]]}},
  {input:input([b],[]),expect:{ok:false}},
  {input:input([a],[['a',1,[b]],b1]),expect:{ok:true,plan:[['a',1],['b',1]]}},
]
export const faults = ['ignore-lock','greedy','forget-shared','reject-cycles','charge-removal',
  'charge-addition','root-priority','last-root','no-repeated-root']

// Exhaustively check complete assignments independently of the writer's search order.
export function oracle({roots,catalog,locked},fault) {
  const names = [...new Set(catalog.map(r => r[0]))].sort()
  const order = fault === 'root-priority' ? [...new Set([...roots.map(r => r[0]),...names])] : names
  const pins = new Map(locked)
  const releases = names.map(name => catalog.filter(r => r[0] === name))
  const chosen = new Map()
  let best, cost = Infinity
  if (fault === 'last-root') roots = roots.slice(-1)
  if (fault === 'no-repeated-root') roots = roots.filter(([name], i) => roots.findIndex(r => r[0] === name) === i)

  function inspect() {
    const seen = new Set(), visiting = new Set()
    function visit([name,lo,hi]) {
      if (fault === 'forget-shared' && seen.has(name)) return true
      const selected = chosen.get(name)
      if (!selected || selected[1] < lo || selected[1] > hi) return false
      if (fault === 'greedy' && catalog.some(([id,v]) => id === name && v > selected[1] && v <= hi)) return false
      if (fault === 'reject-cycles' && visiting.has(name)) return false
      if (seen.has(name)) return true
      seen.add(name)
      visiting.add(name)
      if (!selected[2].every(visit)) return false
      visiting.delete(name)
      return true
    }
    if (!roots.every(visit) || seen.size !== chosen.size) return
    const plan = new Map([...chosen].map(([name,row]) => [name,row[1]]))
    let changes = [...plan].filter(([name,v]) => pins.has(name) ? pins.get(name) !== v : fault === 'charge-addition').length
    if (fault === 'ignore-lock') changes = 0
    if (fault === 'charge-removal') changes += locked.filter(([name]) => !plan.has(name)).length
    if (changes > cost) return
    if (changes === cost) {
      const key = order.find(k => best.get(k) !== plan.get(k))
      if (key === undefined || (plan.get(key) ?? 0) < (best.get(key) ?? 0)) return
    }
    cost = changes
    best = plan
  }
  function enumerate(i) {
    if (i === names.length) return inspect()
    enumerate(i+1)
    for (const row of releases[i]) {
      chosen.set(names[i],row)
      enumerate(i+1)
    }
    chosen.delete(names[i])
  }
  enumerate(0)
  return best ? {ok:true, plan:[...best]} : {ok:false}
}

export function valid({roots,catalog,locked}) {
  const str = s => typeof s === 'string' && /^[\x20-\x7e]+$/.test(s)
  const pos = n => Number.isSafeInteger(n) && n > 0
  const list = rows => Array.isArray(rows) && rows.every(r => Array.isArray(r) && r.length === 3 &&
    str(r[0]) && pos(r[1]) && pos(r[2]) && r[1] <= r[2])
  const versions = new Map()
  return list(roots) && Array.isArray(locked) && locked.every(r => Array.isArray(r) && r.length === 2 &&
    str(r[0]) && pos(r[1])) && new Set(locked.map(r => r[0])).size === locked.length &&
    Array.isArray(catalog) && catalog.every(r => {
      if (!Array.isArray(r) || r.length !== 3 || !str(r[0]) || !pos(r[1]) || !list(r[2])) return false
      const values = versions.get(r[0]) ?? new Set()
      if (values.has(r[1])) return false
      versions.set(r[0],values.add(r[1]))
      return values.size <= 3 && versions.size <= 6
    })
}

export const probes = {
  'empty-roots': input([],[a1],[['a',1]]),
  'missing-dependency': input([a],[['a',1,[b]]]),
  'sort-plan': input([b,a],[a1,b1]),
  'upper-bound': input([req('a',1,1)],[a2,a1]),
  'honor-lock': input([a],[a1,a2],[['a',1]]),
  'rollback': input([a],[a1,['a',2,[req('missing')]]]),
  'intersect': input([a,req('a',1,1)],[a1,a2]),
  'shared-pin': input([a,b],[a1,a2,['b',1,[req('a',1,1)]]]),
  'compatible-cycle': input([a],[['a',1,[b]],['b',2,[a]]]),
  'cycle-conflict': input([a],[['a',2,[b]],['b',2,[req('a',1,1)]]]),
  'obsolete-lock': input([a],[a2,['a',1,[b]],b1],[['b',1]]),
  'new-plugin': input([a],[a1,['a',2,[b]],b1]),
  'global-tie': input([b],[a1,a2,['b',1,[req('a',2)]],['b',2,[req('a',1,1)]]]),
  'global-churn': input([a],[['a',2,[req('b',2),req('c',2)]],a1,b2,['c',2,[]]],[['a',2],['b',1],['c',1]]),
  'numeric-order': input([req('Z',1,10),req('__proto__')],[['Z',9,[]],['Z',10,[]],['__proto__',1,[]]]),
}
export const legacy = ['empty-roots','missing-dependency','sort-plan','upper-bound']
export function generate(n) {
  const names = ['a','b','c','d','e']
  const dep = () => req(names[n(5)],1+n(2),2)
  const catalog = names.flatMap(name => [1,2].map(v => [name,v,Array.from({length:n(3)},dep)]))
  const locks = names.filter(() => n(2)).map(name => [name,1+n(2)])
  return input([dep(),dep()],catalog.reverse(),locks)
}
