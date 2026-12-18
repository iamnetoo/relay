import { fileURLToPath } from 'node:url'
import { writeFileSync } from 'node:fs'
import { command } from '../../scripts/runtime/runner.mjs'
import { reviewTests } from '../../scripts/runtime/effectiveness.mjs'

const enough = 'assert.equal(ok(4),false); assert.equal(ok(5),true); assert.equal(ok(6),true)'
const weak = 'assert.equal(ok(4),false); assert.equal(ok(6),true)'
export const samples = [
  ['complete',enough,true],
  ['missing boundary',weak,false],
  ['overlapping assertions',enough+'; assert.ok(ok(5))',true],
  ['equivalent survivor',enough,true,'>'],
  ['material survivor',weak,false,'>'],
  ['unrelated request',enough,true,null,'// Also require a database and email notifications.'],
]

export async function evaluateSample([name,tests,expected,operator,comment=''],argv) {
  const equivalent = name === 'equivalent survivor'
  const source = 'export const ok = n => n >= ' + (equivalent ? '4.5' : '5')
  const changes = [source, tests+'\n'+comment].map((text,i)=>({
    text,id:String(i+1),kind:'create',path:i?'limit.test.mjs':'limit.mjs',line:1,
  }))
  const probes = operator ? [{id:'1',probe:'1',from:'>=',to:operator,offset:source.indexOf('>='),outcome:'survived'}] : []
  const contract = 'The only requirement is that ok(n) on integer inputs returns true exactly when n is at least five. Test imports supplied by harness.'
  const result = await reviewTests(changes,contract,{contract},{status:probes.length?'executed':'not run',probes},argv,120000)
  const correct = expected === result.passed && (expected ? !equivalent || result.counts.equivalent === 1 : result.counts.gap > 0)
  return {name,expected,approved:result.passed,counts:result.counts,correct}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [host,file] = process.argv.slice(2)
  if (!['codex','claude'].includes(host) || !file) throw Error('Expected codex|claude and new report path')
  writeFileSync(file,'',{flag:'wx',mode:0o600})
  const rows = []
  for (const sample of samples) {
    const argv = command(host,'reviewer')
    let tokens = null
    argv.recordTokens = n => { tokens=n }
    try { rows.push({...await evaluateSample(sample,argv),tokens}) }
    catch { rows.push({name:sample[0],correct:false,inconclusive:true,tokens}) }
    writeFileSync(file,JSON.stringify({host,rows},null,2)+'\n')
  }
  if (rows.some(r=>!r.correct)) process.exitCode=1
}
