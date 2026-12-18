import { isDeepStrictEqual as equal } from 'node:util'

// Output faults independent of the original 37 variants. No task inputs or
// reference data are sent to the writer or the independent reviewers.
export const variants = {
  feed: {
    'sort-ids-after-paging': o => ({...o, ids:[...o.ids].sort()}),
    'lose-resume-cursor': (o,i) => i.after ? {...o,next:null} : o,
  },
  refunds: {
    'reverse-errors': o => ({...o,rejected:[...o.rejected].reverse()}),
    'drop-target-error': o => ({...o,rejected:o.rejected.filter(r=>r[1]!=='target')}),
  },
  capacity: {
    'last-span-only': o => o.length > 2 ? o.slice(-1) : o,
    'reverse-spans': o => o.length > 2 ? [...o].reverse() : o,
  },
  resolver: {
    'reject-empty-plan': o => o.ok && !o.plan.length ? {ok:false} : o,
    'truncate-plan': o => o.ok && o.plan.length > 2 ? {...o,plan:o.plan.slice(0,2)} : o,
  },
}

export function transfer(name, tests, valid) {
  const entries = Object.entries(variants[name])
  const surviving = entries.filter(([,mutate]) => !valid ||
    !tests.some(({input,expect}) => !equal(mutate(expect,input),expect))).map(([id])=>id)
  return {mutants:entries.length,surviving}
}
