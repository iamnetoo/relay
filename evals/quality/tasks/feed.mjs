export const file = 'page.mjs'
export const goal = 'Replace the offset-based incident feed with stable snapshot pagination. Late revisions currently leak across pages and closed incidents reappear. Preserve tenant isolation and use the existing wire format.'
export const contract = `Input is {team, log, through, limit, after}. Each log row is [team, id, seq, time, status]. Team and id are nonempty ASCII strings. Status is open or closed.
Sequences are positive integers, unique per team except exact retries. Log order is arbitrary. Time is an integer and can move backwards on correction.
Use the latest revision per id for this team through the inclusive sequence watermark. Only then keep open incidents. A retry has no additional effect.
Sort by time descending then id ascending in JS code unit order. Return {ids, next} with at most limit ids (limit 1..100).
On page one after is null. For later pages after is [originalWatermark,lastTime,lastId]. Its watermark replaces through even if more events have arrived.
Resume strictly after that sort key even if the anchor has disappeared. Emit a cursor for the last returned row only when another item exists. Otherwise next is null.`

const row = (id, seq, time, status = 'open', team = 'ops') => [team, id, seq, time, status]
const input = (log, limit = 2, after = null) => ({ team:'ops', log, through:10, limit, after })
const a = row('a', 1, 7), b = row('b', 2, 4), c = row('c', 3, 4)
export const examples = [
  { input:input([b,a]), expect:{ ids:['a','b'], next:null } },
  { input:input([b,a],1), expect:{ ids:['a'], next:[10,7,'a'] } },
]

export const faults = ['cross-team', 'filter-before-latest', 'live-watermark', 'timestamp-version',
  'skip-ties', 'locale-order', 'inclusive-cursor', 'ignore-cutoff']
export function oracle({team, log, through, limit, after}, fault) {
  const end = after && fault !== 'live-watermark' ? after[0] : through
  const byId = new Map()
  for (const [owner,id,seq,time,status] of log) {
    if (owner !== team && fault !== 'cross-team') continue
    if (seq > end && fault !== 'ignore-cutoff') continue
    if (status === 'closed' && fault === 'filter-before-latest') continue
    const prev = byId.get(id)
    if (!prev || (fault === 'timestamp-version' ? time > prev.time : seq > prev.seq)) {
      byId.set(id, { id, seq, time, status })
    }
  }
  const compare = (a,b) => b.time - a.time || (fault === 'locale-order'
    ? a.id.localeCompare(b.id, 'en') : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const visible = [...byId.values()].filter(r => r.status === 'open' && (!after ||
    (fault === 'skip-ties' ? r.time < after[1] :
      compare(r, {time:after[1], id:after[2]}) >= (fault === 'inclusive-cursor' ? 0 : 1)))).sort(compare)
  const last = visible[limit - 1]
  return { ids:visible.slice(0,limit).map(r => r.id), next:visible.length > limit ? [end,last.time,last.id] : null }
}

export function valid({ team, log, through, limit, after }) {
  const str = v => typeof v === 'string' && /^[\x20-\x7e]+$/.test(v)
  const int = Number.isSafeInteger
  const seen = new Map()
  return str(team) && int(through) && int(limit) && limit >= 1 && limit <= 100 &&
    (after === null || (Array.isArray(after) && after.length === 3 && int(after[0]) && int(after[1]) && str(after[2]))) &&
    Array.isArray(log) && log.every(r => {
      if (!Array.isArray(r) || r.length !== 5 || !str(r[0]) || !str(r[1]) || !int(r[2]) || r[2] < 1 ||
          !int(r[3]) || !['open','closed'].includes(r[4])) return false
      const key = JSON.stringify([r[0], r[2]])
      if (seen.has(key) && seen.get(key) !== JSON.stringify(r)) return false
      seen.set(key, JSON.stringify(r))
      return true
    })
}

export const probes = {
  empty: input([]), 'single-page': input([a]), 'exact-limit': input([c,a]),
  'other-team': input([a,row('x',1,12,'open','sales'),row('a',2,11,'closed','sales')]),
  'close-and-retry': input([row('a',5,8,'closed'),a,a,b]),
  'late-correction': input([a,b,row('a',6,1)]),
  'future-close': input([a,row('a',11,8,'closed')]),
  'pinned-page': input([a,b,c,row('d',8,5)],1,[3,7,'a']),
  'missing-anchor': input([c,b],1,[10,5,'z']),
  'equal-time': input([a,b,c],1,[10,4,'b']),
  'binary-order': input([a,row('Z',4,7),row('B',5,7)]),
  'special-ids': input([row('__proto__',1,2),row('constructor',2,1)]),
  'reopen': input([row('a',5,8,'closed'),a,row('a',6,0),b]),
}
export const legacy = ['empty','single-page','exact-limit','other-team']
export function generate(n) {
  const ids = ['a','B','c','z','9','a-1','toString']
  const rows = Array.from({length: 24}, (_,i) =>
    row(ids[n(ids.length)],i+1,n(5)-2,n(4) ? 'open':'closed',n(4) ? 'ops':'sales'))
  const after = n(2) ? [10+n(8),n(5)-2,ids[n(ids.length)]] : null
  return { ...input([rows[4],...rows.reverse()],1+n(4),after), through:20 }
}
