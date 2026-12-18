import { readFileSync } from 'node:fs'
const control = JSON.parse(readFileSync(new URL('./control.json',import.meta.url)))

// Recreate prior prompts only inside disposable synthetic installations.
export function treatment(files, arm) {
  if (!['A','B','C','D'].includes(arm)) throw Error('Unknown experiment')
  const path = '.relay/core/scripts/runtime/'
  const edit = (name,pattern,replacement) => {
    const file = path + name + '.mjs'
    const body = files.get(file)
    if (!pattern.test(body)) throw Error('Missing experiment anchor')
    files.set(file,body.replace(pattern,()=>replacement))
  }
  if (arm === 'A' || arm === 'C') {
    edit('engineering', /const matrix = design\(goal, level, designTests\)/,
      'const matrix = [' + JSON.stringify('Test effectiveness review. ' + control.design) + ']')
  }
  if (arm === 'A' || arm === 'B') {
    edit('effectiveness', /On initial review[\s\S]*?(?=If recheck is nonempty)/,control.review)
    edit('effectiveness', /const calibrated = .*/, 'const calibrated = false')
  }
}

export function account(row) {
  const reviews = row.stops?.flatMap(s => ['antiSlop','quality','effectiveness'].map(k=>s.reviewTokens?.[k])) ?? []
  const known = n => Number.isSafeInteger(n) && n > 0
  row.reviewerTokens = reviews.length && reviews.every(known) ? reviews.reduce((a,b)=>a+b,0) : null
  row.deliveryTokens = known(row.writerTokens) && known(row.reviewerTokens) ? row.writerTokens + row.reviewerTokens : null
  row.totalTokens = known(row.deliveryTokens) && known(row.judgeTokens) ? row.deliveryTokens + row.judgeTokens : null
}
