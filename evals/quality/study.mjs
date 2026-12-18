import { writeFileSync } from 'node:fs'
import { compare, providerErrors } from './compare.mjs'
import { tasks } from './benchmark.mjs'

const [prefix, ...models] = process.argv.slice(2)
if (!prefix || models.length !== 2 || new Set(models).size !== 2) throw Error('Expected output prefix and two writer IDs')
const jobs = models.flatMap(model => Object.keys(tasks).map(task=>({model,task})))
const arms = ['A','B','C','D']
const panels = arms.map(experiment=>({dry:false,experiment,groups:[]}))
for (const panel of panels) writeFileSync(prefix+panel.experiment+'.json','',{flag:'wx',mode:0o600})
console.error('32 billable writers plus reviews and blind grading. Four concurrent sessions.')
for (let round=0; round<8; round++) {
  const results = await Promise.all(arms.map(async (experiment,i) => {
    const {model,task} = jobs[(round + 2*i)%jobs.length]
    const group = await compare({host:'codex',reviewer:'codex',task,iteration:1,model,qualityOnly:true,
      blind:true,profile:{experiment},timeout:600000})
    const panel = panels[i]
    panel.groups.push(group)
    panel.timestamp = new Date().toISOString()
    writeFileSync(prefix+experiment+'.json',JSON.stringify(panel,null,2)+'\n')
    console.error(experiment,model,task,group.error ?? group.complete)
    return group
  }))
  if (results.some(g=>providerErrors.has(g.error))) throw Error('Provider unavailable')
  if (results.some(g=>!g.complete)) process.exitCode=1
}
