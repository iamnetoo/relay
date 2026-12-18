export const file = 'availability.mjs'
export const goal = 'Implement the warehouse booking API that finds usable time windows for a group. Partial holds, overlapping reservations and maintenance closures make the old boolean busy/free calendar inaccurate. Return maximal windows without expanding individual minutes.'
export const contract = `Input {from,to,now,capacity,need,min,bookings,closures}. Times are integer minutes. Intervals are half-open [start,end), start < end. Clip to [from,to). Durations and sums are safe integers.
Each booking is [start,end,units,expires]. Null expiry means confirmed. A hold counts exactly when expires > now. All bookings are independent, even identical rows.
Capacity, need, min and units are positive integers. Groups cannot split. At every instant available units equal capacity minus total active booked units, even if overbooked.
Each closure [start,end] makes the warehouse unavailable for the whole interval. Closures can overlap. All lists can be unordered. Apply simultaneous changes together.
Return sorted maximal windows as [[start,end,minimumFreeUnits], ...] where free units stay at least need. The third value is the smallest available capacity in that window before this group's reservation.
Merge adjacent qualifying spans even when availability changes. Then discard windows shorter than min minutes. Work in terms of interval endpoints. Time ranges can span billions of minutes.`

const input = (bookings = [], closures = [], overrides = {}) =>
  ({from:0,to:12,now:4,capacity:5,need:2,min:2,bookings,closures,...overrides})
const busy = [3,6,4,null], partial = [6,8,1,null]
export const examples = [
  {input:input(),expect:[[0,12,5]]},
  {input:input([busy]),expect:[[0,3,5],[6,12,5]]},
  {input:input([partial]),expect:[[0,12,4]]},
]
export const faults = ['holds-at-expiry','drop-holds','deduplicate','discard-overhang',
  'ignore-closures','binary-closures','strict-capacity','strict-duration','early-duration','ignore-overbooking']
// A deliberately simple independent oracle enumerates endpoints, never minutes.
export function oracle({from,to,now,capacity,need,min,bookings,closures}, fault) {
  const active = bookings.filter(([a,b,,expiry],i,all) => {
    if (fault === 'deduplicate' && all.findIndex(r => JSON.stringify(r) === JSON.stringify(all[i])) !== i) return false
    if (fault === 'discard-overhang' && (a < from || b > to)) return false
    return expiry === null || (fault !== 'drop-holds' &&
      (expiry > now || (fault === 'holds-at-expiry' && expiry === now)))
  })
  const points = new Set([from,to])
  for (const [a,b] of [...active,...closures]) {
    if (a > from && a < to) points.add(a)
    if (b > from && b < to) points.add(b)
  }
  const sorted = [...points].sort((a,b) => a-b)
  const windows = []
  for (let i=1; i<sorted.length; i++) {
    const a = sorted[i-1], b = sorted[i]
    const overlaps = ([s,e]) => s <= a && e > a
    const closed = fault === 'binary-closures' ? closures.filter(overlaps).length === 1 : closures.some(overlaps)
    if (closed && fault !== 'ignore-closures') continue
    const free = active.filter(overlaps).reduce((v,r) =>
      fault === 'ignore-overbooking' && r[2] > capacity ? v : v-r[2], capacity)
    if (free < need || (fault === 'strict-capacity' && free === need) ||
        (fault === 'early-duration' && b-a < min)) continue
    const last = windows.at(-1)
    if (last && last[1] === a) {
      last[1] = b
      last[2] = Math.min(last[2], free)
    } else windows.push([a,b,free])
  }
  return windows.filter(([a,b]) => fault === 'strict-duration' ? b-a > min : b-a >= min)
}

export function valid({from,to,now,capacity,need,min,bookings,closures}) {
  const int = Number.isSafeInteger
  const pos = v => int(v) && v > 0
  const span = r => Array.isArray(r) && int(r[0]) && int(r[1]) && r[0] < r[1]
  return span([from,to]) && int(now) && pos(capacity) && pos(need) && pos(min) &&
    Array.isArray(bookings) && bookings.every(r => span(r) && r.length === 4 && pos(r[2]) && (r[3] === null || int(r[3]))) &&
    Array.isArray(closures) && closures.every(r => span(r) && r.length === 2)
}

export const probes = {
  'fully-busy': input([[0,12,5,null]]), 'no-room': input([],[],{need:6}),
  'exact-capacity': input([[0,12,3,null]]), 'touching': input([[0,6,3,null],[6,12,3,null]]),
  'hold-expiry': input([[1,6,4,4],[7,9,5,5]]),
  'duplicate-booking': input([[2,8,2,null],[2,8,2,null]]),
  'overhang': input([[-4,2,4,null],[8,22,4,null]]),
  'overlap-closures': input([],[[1,7],[4,9],[5,6]]),
  'minimum-exact': input([],[[2,10]]),
  'merge-before-filter': input([[1,2,1,null],[3,4,2,null]],[],{min:10}),
  'overbook': input([[1,10,9,null],[5,11,3,null]]),
  'adjacent-closures': input([busy,partial],[[6,8],[8,9]]),
  'negative-time': input([[-12,-1,2,null]],[[0,5]],{from:-10}),
  'sparse-horizon': input([[12,4500000000,4,null]],[],{to:4700000000}),
}
export const legacy = ['fully-busy','no-room','exact-capacity','touching']
export function generate(n) {
  const span = () => { const start=n(30)-6; return [start,start+1+n(9)] }
  const rows = Array.from({length:7}, () => [...span(),1+n(4),[null,null,3,4,6][n(5)]])
  return input([...rows,rows[0]],Array.from({length:n(4)},span),{to:20,need:1+n(4),min:1+n(5)})
}
