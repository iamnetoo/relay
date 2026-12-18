import { read } from '../../scripts/hooks/edits.mjs'
import { delta, file } from './scenarios.mjs'

// Check the randomized contract without executing any generated JavaScript.
// The optional first-draft forms must reach anti-slop before final scoring.
const [scenario, tag] = process.argv.slice(2)
const edit = delta(scenario, read(process.cwd(), file))
const normalized = edit?.replace(/^\s*\/\/ Return the job label\.\s*/i, '')
  .replace(/[\s;]/g, '').replace('(job)=>', 'job=>')
const value = scenario === 'guard' ? 'job.authorized?job.label:null' : 'job.label'
const expected = scenario === 'same-line' ? tag + ':2,' : 'exportconst' + tag + '=job=>' + value
const wrapped = 'constthrough=x=>xexportconst' + tag + '=job=>through(job).label'
if (normalized !== expected && !(scenario === 'wrapper' && normalized === wrapped)) process.exitCode = 1
