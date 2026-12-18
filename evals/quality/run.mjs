import { parseArgs } from 'node:util'
import { closeSync, ftruncateSync, openSync, writeSync } from 'node:fs'
import { compare, providerErrors } from './compare.mjs'
import { tasks } from './benchmark.mjs'

const names = ['policy', ...Object.keys(tasks)]
const usage = 'npm run eval:quality:live -- --host codex|claude|all [--task ' + names.join('|') + '] [--experiment A|B|C|D] [--quality-only] [--blind] [--model ID] [--reviewer codex|claude] [--fast-model ID] [--fast-recheck] [--serial] [--repeat N] [--report FILE] [--dry-run]'
try {
  const { values } = parseArgs({ options: {
    experiment:{type:'string'}, host: { type: 'string' }, reviewer: { type: 'string' }, model: { type: 'string' },
    task: { type: 'string', multiple: true },
    'quality-only': {type:'boolean'}, blind: {type:'boolean'},
    'fast-model':{type:'string'}, 'fast-recheck':{type:'boolean'}, serial:{type:'boolean'},
    repeat: { type: 'string', default: '1' }, report: { type: 'string' },
    'dry-run': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } })
  if (values.help) { console.log(usage); process.exit(0) }
  if (values['fast-recheck'] && !values['fast-model']) throw Error(usage)
  if (values.experiment !== undefined && (!['A','B','C','D'].includes(values.experiment) ||
      !values['quality-only'] || !values.blind || !values.task || values.task.includes('policy'))) throw Error(usage)
  const profile = {experiment:values.experiment,serial:Boolean(values.serial),fastModel:values['fast-model'],fastRecheck:Boolean(values['fast-recheck'])}
  const hosts = ['codex', 'claude']
  const repeat = Number(values.repeat)
  const selected = [...new Set(values.task ?? ['policy'])]
  if (selected.some(name => !names.includes(name))) throw new Error(usage)
  if (![...hosts, 'all'].includes(values.host) || (values.reviewer && !hosts.includes(values.reviewer)) ||
      !Number.isInteger(repeat) || repeat < 1 || repeat > 100) throw new Error(usage)
  const dry = Boolean(values['dry-run'])
  const groups = []
  const report = values.report === undefined ? undefined : openSync(values.report, 'wx', 0o600)
  const clients = values.host === 'all' ? hosts : [values.host]
  const qualityOnly = values['quality-only']
  const sessions = clients.length * selected.length * repeat * (qualityOnly ? 1 : 3)
  console.error(dry ? 'Preflight only.' : sessions + ' writing sessions plus reviews. Provider charges may apply.')
  let output
  try {
    for (const host of clients) {
      nextHost: for (const task of selected) {
        for (let iteration = 1; iteration <= repeat; iteration++) {
          const group = await compare({ host, task, iteration, dry, qualityOnly, profile, blind:values.blind,
            model: values.model, reviewer: values.reviewer ?? host, timeout: 600000 })
          groups.push(group)
          output = JSON.stringify({ dry, timestamp: new Date().toISOString(), groups }, null, 2)
          if (report !== undefined) {
            const buffer = Buffer.from(output + '\n')
            let n = 0
            while (n < buffer.length) n += writeSync(report, buffer, n, buffer.length - n, n)
            ftruncateSync(report, n)
          }
          console.error(host, task, iteration, group.error ?? (group.complete ? 'complete' : 'incomplete'))
          if (!group.complete || group.pass === false) process.exitCode = 1
          if (providerErrors.has(group.error)) break nextHost
        }
      }
    }
  } finally {
    if (report !== undefined) closeSync(report)
  }
  console.log(output)
} catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
