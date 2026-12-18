// Example trusted adapter for an isolated, synthetic transfer module.
// The operator supplies its path and enables a disposable workspace.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const {runId,technique,changes} = JSON.parse(readFileSync(0,'utf8'))
const target = process.argv[2]
const reviewed = changes.map(c => c.id)
if (technique !== 'property-based-testing' || !changes.length ||
    changes.some(c => c.path !== target || !['edit','create'].includes(c.kind))) {
  console.log(JSON.stringify({runId,technique,reviewed,status:'unknown'}))
} else {
  const {transfer} = await import(pathToFileURL(resolve(target)))
  let cases = 0, status = 'passed'
  for (let from = 1; from <= 32; from++) {
    for (let amount = 1; amount <= from; amount++) {
      const to = 10
      const [debit,credit] = transfer(from,to,amount)
      cases++
      if (debit !== from - amount || credit !== to + amount || debit + credit !== from + to) {
        status = 'failed'
        break
      }
    }
    if (status === 'failed') break
  }
  const evidence = {scope:'Integer source balance 1..32, target 10, positive affordable transfers',
    result:status === 'passed' ? 'Balances conserved' : 'Transfer or balance mismatch',cases}
  console.log(JSON.stringify({runId,technique,reviewed,status,evidence}))
}
