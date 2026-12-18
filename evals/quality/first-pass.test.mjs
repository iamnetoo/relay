import assert from 'node:assert/strict'
import {test} from 'node:test'
import {bundle} from '../../scripts/lib/bundle.mjs'
import {design,limits} from '../../scripts/runtime/design.mjs'
import {designTests,validProof,reviewTests} from '../../scripts/runtime/effectiveness.mjs'
import {completion,metered} from '../../scripts/runtime/meter.mjs'
import {account,treatment} from './experiment.mjs'
import {tasks,workload} from './benchmark.mjs'
import {transfer} from './generalization.mjs'

test('risk selection fits estimated tier budgets and never reflects arbitrary input',()=>{
  const goal='PRIVATE concurrency interval aggregation order state dependency tenant pagination worker'
  for(const [level,max] of Object.entries(limits)){
    const text=design(goal,level,designTests).join('\n')
    assert.ok(text.length<=max*3)
    assert.doesNotMatch(text,/PRIVATE/)
    assert.match(text,/failing assertion/)
  }
  assert.equal(design('rename','critical',designTests).length,1)
  assert.equal(design(goal,'critical',designTests).length,9)
})

test('only selected factors change between synthetic installations',()=>{
  const variants=['A','B','C','D'].map(arm=>{
    const files=bundle('codex')
    treatment(files,arm)
    return ['engineering','effectiveness'].map(n=>files.get('.relay/core/scripts/runtime/'+n+'.mjs'))
  })
  const [a,b,c,d]=variants
  assert.equal(a[0],c[0])
  assert.equal(a[1],b[1])
  assert.equal(b[0],d[0])
  assert.equal(c[1],d[1])
  assert.notEqual(a[0],d[0])
  assert.notEqual(a[1],d[1])
})

test('generalization faults survive public checks but have valid distinguishing inputs',()=>{
  for (const [name,spec] of Object.entries(tasks)){
    assert.equal(transfer(name,spec.examples,true).surviving.length,2)
    assert.equal(transfer(name,workload(name,1).hidden,true).surviving.length,0)
    assert.equal(transfer(name,workload(name,1).hidden,false).surviving.length,2)
  }
})

test('usage includes all attempts, unknown usage stays unknown',()=>{
  const usage={input_tokens:16,output_tokens:4,cached_input_tokens:12}
  assert.equal(metered(['codex','exec','-'])[2],'--json')
  assert.equal(completion('claude',JSON.stringify({result:'ok',usage})).tokens,20)
  const raw=[{type:'item.completed',item:{type:'agent_message',text:'ok'}},{type:'turn.completed',usage}]
  assert.equal(completion('codex',raw.map(e=>JSON.stringify(e)).join('\n')).tokens,20)
  const row={writerTokens:31,judgeTokens:6,stops:[{reviewTokens:{antiSlop:5,quality:7,effectiveness:8}}]}
  row.stops.push(structuredClone(row.stops[0]))
  account(row)
  assert.equal(row.totalTokens,77)
  delete row.stops[0].reviewTokens.quality
  account(row)
  assert.equal(row.totalTokens,null)
})

test('calibration requires contrasting outcomes and rejects suggestions for survivors',async()=>{
  const proof={expected:'true',incorrect:'false',missedBy:'only tested 7'}
  assert.ok(validProof(proof))
  assert.equal(validProof({...proof,incorrect:'true'}),false)
  assert.equal(validProof({...proof,missedBy:''}),false)
  const judge=[process.execPath,'-e',`
    const {reviewId,mutations}=JSON.parse(require('fs').readFileSync(0))
    const c={id:'1',invariant:'limit',fault:'strict',example:'at five',verdict:'suggestion',probe:mutations.probes[0]?.probe}
    console.log(JSON.stringify({reviewId,reviewed:['1'],challenges:[c],findings:[]}))
  `]
  const review=probes=>reviewTests([{id:'1',text:'x>=5'}],'inclusive',{}, {probes},judge,3000)
  assert.ok((await review([])).passed)
  await assert.rejects(review([{id:'1',outcome:'survived',probe:'a'}]),/Invalid survivor/)
})
