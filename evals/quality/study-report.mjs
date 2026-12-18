import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {performanceReport} from './performance.mjs'

export function compareArms(panels, historical) {
  const summary = {}
  for (const arm of 'ABCD') {
    const panel = panels[arm]
    if (panel?.dry !== false || !panel.groups?.length || panel.groups.some(g=>g.profile?.experiment!==arm)) {
      throw Error('Invalid panel ' + arm)
    }
    const stats = performanceReport(panel.groups,panels.A.groups)
    const rows = panel.groups.map(g=>g.rows[0])
    const transfer = rows.map(r=>r.generalization)
    const available = transfer.every(t=>t?.mutants===2 && Array.isArray(t.surviving))
    summary[arm] = {
      ...stats,
      generalization:available ? {killed:transfer.reduce((n,t)=>n+2-t.surviving.length,0),mutants:2*rows.length} : null,
    }
  }
  const current = summary.D
  const previous = performanceReport(panels.D.groups,historical)
  return {pass:current.pass && summary.A.checks.completePanel && summary.A.checks.accounting &&
      previous.checks.tokens && previous.checks.latency,
    historical:{meanWriterTokens:previous.previousWriterTokens,meanMs:previous.previousMs,
      tokens:previous.checks.tokens,latency:previous.checks.latency},summary}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const [prefix,reference]=process.argv.slice(2)
  const load = file=>JSON.parse(readFileSync(file,'utf8'))
  const panels=Object.fromEntries([...'ABCD'].map(k=>[k,load(prefix+k+'.json')]))
  const report=compareArms(panels,load(reference).groups)
  console.log(JSON.stringify(report,null,2))
  if(!report.pass)process.exitCode=1
}
