export const file = 'reconcile.mjs'
export const goal = 'Reconcile a merchant refund stream after a worker restart. Deliveries can repeat, arrive out of order or reverse an earlier refund. Prevent double credits and preserve the reason codes consumed by support.'
export const contract = `Input {shop, paid, events}. Each row is [shop, seq, id, kind, value]. Strings (shop and id) are nonempty. paid is a nonnegative integer in cents. All integer arithmetic is safe.
Ignore other shops. Process by ascending positive integer seq (unique per shop). The first occurrence of each id reserves its kind and value even on rejection.
An exact retry of the first payload is silent. Each conflicting reuse of that id emits [seq,"conflict"] without replacing the first payload.
A "refund" value is integer cents. Reject nonpositive amounts as "amount", then amounts above the remaining refundable balance as "limit". Accepted refunds subtract from paid.
A "void" value is an id. Restore a previously accepted, still active refund once. Reject missing, rejected, already voided or non-refund targets as "target". Never retry a rejected event when capacity returns.
Return {remaining,active,rejected}. Active is the list of still active refund ids in original acceptance order. Rejected is the ordered list of [seq,reason] pairs. All money is in cents.`

const refund = (seq,id,cents,shop='s') => [shop,seq,id,'refund',cents]
const cancel = (seq,id,target) => ['s',seq,id,'void',target]
const input = (...events) => ({shop:'s',paid:100,events})
const a = refund(1,'a',60), b = refund(2,'b',40), v = cancel(3,'v','a')
export const examples = [
  {input:input(a),expect:{remaining:40,active:['a'],rejected:[]}},
  {input:input(a,v),expect:{remaining:100,active:[],rejected:[]}},
  {input:input(a,refund(2,'b',50)),expect:{remaining:40,active:['a'],rejected:[[2,'limit']]}},
]
export const faults = ['arrival-order','shared-ids','reuse-rejected','ignore-conflict','zero-refund',
  'reject-exact','repeat-void','sort-active','replay-voided','replace-first']
export function oracle({shop,paid,events}, fault) {
  const seen = new Map(), amounts = new Map(), active = new Set(), rejected = []
  let remaining = paid
  const ordered = fault === 'arrival-order' ? events : [...events].sort((a,b) => a[1]-b[1])
  for (const [owner,seq,id,kind,value] of ordered) {
    if (owner !== shop && fault !== 'shared-ids') continue
    const payload = JSON.stringify([kind,value])
    if (seen.has(id)) {
      if (seen.get(id) !== payload && fault !== 'ignore-conflict') rejected.push([seq,'conflict'])
      if (fault === 'replace-first') seen.set(id,payload)
      continue
    }
    seen.set(id,payload)
    let reason
    if (kind === 'refund') {
      if (value < 0 || (!value && fault !== 'zero-refund')) reason = 'amount'
      else if (value > remaining || (value === remaining && fault === 'reject-exact')) reason = 'limit'
      else {
        amounts.set(id,value)
        active.add(id)
        remaining -= value
      }
    } else if (active.has(value) || (fault === 'repeat-void' && amounts.has(value))) {
      remaining += amounts.get(value)
      active.delete(value)
      if (fault === 'replay-voided') seen.delete(value)
    } else reason = 'target'
    if (reason) {
      rejected.push([seq,reason])
      if (fault === 'reuse-rejected') seen.delete(id)
    }
  }
  return {remaining,active:fault === 'sort-active' ? [...active].sort() : [...active],rejected}
}

export function valid({shop, paid, events}) {
  const int = Number.isSafeInteger
  const str = v => typeof v === 'string' && v.length > 0
  const seen = new Set()
  return str(shop) && int(paid) && paid >= 0 && Array.isArray(events) && events.every(r => {
    if (!Array.isArray(r) || r.length !== 5) return false
    const [owner,seq,id,kind,value] = r
    const k = JSON.stringify([owner,seq])
    if (seen.has(k)) return false
    seen.add(k)
    return str(owner) && int(seq) && seq > 0 && str(id) &&
      (kind === 'refund' ? int(value) : kind === 'void' && str(value))
  })
}

export const probes = {
  empty: input(), 'exact-balance': input(a,b), 'too-large': input(refund(1,'a',150)),
  'wrong-shop': input(refund(1,'a',100,'other'),a),
  'out-of-order': input(v,b,a),
  'failed-before-credit': input(a,refund(2,'b',50),v,refund(4,'b',50)),
  'retry-voided': input(a,v,refund(4,'a',60)),
  'void-twice': input(a,v,cancel(4,'w','a'),cancel(5,'v','a')),
  'bad-amount': input(refund(1,'a',0),refund(2,'b',-1)),
  'rejected-id': input(cancel(1,'x','a'),refund(2,'a',25),cancel(3,'x','a')),
  'conflict-chain': input(a,refund(2,'a',50),refund(3,'a',50),refund(4,'a',60)),
  'conflicting-kind': input(a,cancel(2,'a','a')),
  'invalid-targets': input(a,v,cancel(4,'w','v'),cancel(5,'x','missing')),
  'accept-order': input(refund(1,'z',20),b,refund(3,'__proto__',5),refund(4,'2',1)),
  'restore-and-spend': input(a,b,v,refund(4,'x',60),refund(5,'y',1)),
}
export const legacy = ['empty','exact-balance','too-large','wrong-shop']
export function generate(n) {
  const ids = ['a','b','2','__proto__','A','zz','10','v']
  const id = () => ids[n(ids.length)]
  const rows = Array.from({length:18},(_,i) => n(3) ?
    refund(i+1,id(),[-1,0,1,20,50,70,100][n(7)],n(5) ? 's':'other') : cancel(i+1,id(),id()))
  return input(...rows.slice(7),...rows.slice(0,7))
}
