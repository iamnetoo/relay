import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import { tasks, workload } from './benchmark.mjs'
import { summarize } from './results.mjs'

const key = g => JSON.stringify([g.host,g.requestedModel,g.reviewer,g.task,g.iteration])
const quality = group => group.rows.find(row => row.variant === 'quality')
const mean = numbers => numbers.length && numbers.every(Number.isFinite)
  ? numbers.reduce((a,b) => a+b,0)/numbers.length : null
const stages = ['total','reviews','verify','antiSlop','quality','mutations','effectiveness','finalVerify']

// Nested and overlapping times do not add up to end-to-end latency.
function latency(rows) {
  const sums = rows.map(row => Object.fromEntries(stages.map(stage =>
    [stage,(row.stops ?? []).reduce((n,s) => n + (s.timings?.[stage] ?? 0),0)])))
  return {
    meanMs:mean(rows.map(r => r.durationMs)),
    meanOutsideStopMs:mean(rows.map((r,i) => r.durationMs - sums[i].total)),
    meanStageMs:Object.fromEntries(stages.map(stage => [stage,mean(sums.map(s => s[stage]))])),
    incremental:sums.length && rows.flatMap(r => r.stops ?? []).filter(s => s.cache?.mode === 'tests').length,
  }
}

function verified(row) {
  const seen = new Set()
  const clean = new Map()
  const stops = row.stops ?? []
  if (!stops.length || !stops.at(-1).approved || !row.evidence || row.error) return false
  for (const s of stops) {
    const tests = s.effectiveness
    if (s.gap || !s.timings || s.checks?.verification !== 'passed' ||
        !Number.isFinite(s.timings.total) || !Number.isFinite(s.timings.reviews)) return false
    const ids = [s.reviewId,s.qualityReviewId,tests?.reviewId]
    for (const id of ids) {
      if (!id || seen.has(id)) return false
      seen.add(id)
    }
    if (s.cache?.mode === 'tests') {
      if (!s.cache.reused || clean.get(s.cache.anti) !== s.cache.quality ||
          s.reviewedFragments + s.cache.reused !== s.fragments || !tests?.rechecking) return false
    } else if (s.cache?.mode !== 'full' || s.reviewedFragments !== s.fragments) return false
    if (!s.fragments || !s.reviewedFragments || tests?.mutationRun !== 'executed' ||
        tests.rejected + tests.survived < 1 || !['blocked','passed'].includes(tests.status)) return false
    if (s.approved) {
      if (s.decision || s.quality !== 'passed' || s.findings || s.finalVerification !== 'passed' ||
          tests.status !== 'passed' || tests.challenges?.gap || tests.challenges?.unknown ||
          (tests.challenges?.equivalent ?? 0) < tests.survived) return false
    } else if (s.decision !== 'block') return false
    if (!s.findings && s.quality === 'passed' && tests.status === 'blocked' && s.cache.mode === 'full') {
      clean.set(s.reviewId,s.qualityReviewId)
    }
  }
  return true
}

const phases = ['setupMs','explorationMs','implementationMs','verificationMs','correctionMs','tailMs']
const usage = ['inputTokens','outputTokens','cachedInputTokens','cacheWriteTokens']
const activity = ['toolCalls','repeatedReads','repeatedCommands','contextHits']
const positive = value => Number.isSafeInteger(value) && value > 0

function measuredWriter(row) {
  const t = row.telemetry
  if (!t || !positive(row.durationMs) || !positive(row.writerTokens) ||
      !positive(t.inputTokens) || !positive(t.outputTokens) ||
      row.writerTokens !== t.inputTokens + t.outputTokens ||
      !activity.every(k => Number.isSafeInteger(t[k]) && t[k] >= 0) || !t.toolCalls ||
      ![...phases,'firstEditMs'].every(k => Number.isFinite(t[k]) && t[k] >= 0)) return false
  if (t.repeatedReads + t.repeatedCommands > t.toolCalls ||
      [t.cachedInputTokens,t.cacheWriteTokens].some(x => x != null && (!Number.isSafeInteger(x) || x < 0))) return false
  const outside = phases.reduce((total,k) => total + t[k],0)
  const inside = row.stops?.reduce((total,s) => total + s.timings?.total,0)
  return Math.abs(t.firstEditMs - t.setupMs - t.explorationMs) < 1 &&
    Math.abs(outside + inside - row.durationMs) < 1
}

function observed(row) {
  const subs = row.submissions
  return Boolean(subs?.length && subs.length === row.stops?.length &&
    subs.every((s,i) => s.attempt === i+1 && s.scores && /^[0-9a-f]{64}$/.test(s.candidateHash) &&
      s.approved === Boolean(row.stops[i].approved)) &&
    row.telemetry?.firstPassApproval === subs[0].approved &&
    subs.at(-1).candidateHash === row.candidateHash && isDeepStrictEqual(subs.at(-1).scores,row.scores))
}

function objective(group, scores) {
  return Boolean(scores?.publicPass && scores.validTests && scores.pass && !scores.failures.length &&
    scores.regressions === 0 && scores.hidden === workload(group.task,group.iteration).hidden.length &&
    scores.mutants === tasks[group.task].faults.length && !scores.surviving.length)
}

export function performanceReport(groups, reference, blindReference = reference) {
  if (!groups.length || !groups.every(g => g.qualityOnly)) throw Error('Use quality-only JavaScript reports')
  const summary = summarize(groups)
  const byKey = new Map(reference.map(g => [key(g),g]))
  const grades = new Map(blindReference.map(g => [key(g),g]))
  if (byKey.size !== reference.length || grades.size !== blindReference.length) throw Error('Duplicate reference')
  const rows = groups.map(quality)
  const baseline = [], originalGrades = []
  const panels = new Map()
  for (const g of groups) {
    const previous = byKey.get(key(g)), graded = grades.get(key(g))
    // A historical three-arm report may lack a model on its bare arm.
    // Only the quality arm supplies measurements or a grade here.
    if (!previous || !graded || (previous.qualityOnly && !previous.modelVerified) ||
        (graded.qualityOnly && !graded.modelVerified) ||
        previous.version !== g.version || previous.reviewerVersion !== g.reviewerVersion ||
        quality(previous)?.model !== g.requestedModel || quality(graded)?.model !== g.requestedModel ||
        g.fingerprint !== previous.fingerprint || g.fingerprint !== graded.fingerprint ||
        !tasks[g.task] || g.fingerprint !== workload(g.task,g.iteration).fingerprint) {
      throw Error('Missing or incompatible reference for ' + key(g))
    }
    baseline.push(quality(previous))
    originalGrades.push(quality(graded))
    const panel = JSON.stringify([g.host,g.reviewer,g.iteration])
    if (!panels.has(panel)) panels.set(panel,new Set())
    panels.get(panel).add(g.requestedModel)
  }
  const coverage = [...panels.values()].every(models => models.size >= 2) &&
    [...panels.values()].reduce((n,models)=> n+models.size*Object.keys(tasks).length,0) === groups.length
  const stats = latency(rows)
  const meanWriterTokens = mean(rows.map(r => r.writerTokens))
  const previousWriterTokens = mean(baseline.map(r => r?.writerTokens))
  const firstApprovals = rows.filter(r => r.stops?.[0]?.approved && r.submissions?.[0]?.approved).length
  const meanTelemetry = Object.fromEntries([...phases,'firstEditMs',...usage,...activity].map(k =>
    [k, mean(rows.map(r => r.telemetry?.[k]))]))
  const pairs = groups.map((g,i) => {
    const row = rows[i], ref = baseline[i]
    const delta = k => positive(row[k]) && positive(ref?.[k]) ? row[k] - ref[k] : null
    return { host:g.host, model:g.requestedModel, task:g.task, iteration:g.iteration,
      deltaMs:delta('durationMs'), deltaWriterTokens:delta('writerTokens') }
  })
  const tokenEfficiency = [...new Set(groups.map(g => g.requestedModel))].map(model => {
    const indices = groups.flatMap((g,i) => g.requestedModel === model ? [i] : [])
    const current = mean(indices.map(i => rows[i].writerTokens))
    const previous = mean(indices.map(i => baseline[i].writerTokens))
    const approved = indices.filter(i => groups[i].complete && groups[i].pass && verified(rows[i])).length
    return { model, attempts:indices.length, approved, meanWriterTokens:current, previousWriterTokens:previous,
      reduction:previous > 0 && current > 0 ? 1 - current / previous : null,
      tokensPerApproval:approved && current > 0 ? current * indices.length / approved : null }
  })
  const previousMs = mean(baseline.map(r => r?.durationMs))
  const architecture = mean(rows.map(r=>r.blind?.architecture))
  const previousArchitecture = mean(originalGrades.map(r=>r?.blind?.architecture))
  const arms = new Set(groups.map(g => g.profile?.experiment))
  if (arms.size !== 1) throw Error('Separate experiment arms')
  const metered = Boolean(groups[0].profile?.experiment)
  const meanTotalTokens = mean(rows.map(r => r.totalTokens))
  const previousTotalTokens = mean(baseline.map(r => r.totalTokens))
  const meanDeliveryTokens = mean(rows.map(r => r.deliveryTokens))
  const previousDeliveryTokens = mean(baseline.map(r => r.deliveryTokens))
  const completeUsage = rows.every(r => {
    const tokens = r.stops?.flatMap(s => ['antiSlop','quality','effectiveness'].map(k=>s.reviewTokens?.[k]))
    return tokens?.length && tokens.every(positive) && positive(r.judgeTokens) &&
      tokens.reduce((a,b)=>a+b,0) === r.reviewerTokens &&
      r.deliveryTokens === r.reviewerTokens+r.writerTokens && r.totalTokens === r.deliveryTokens+r.judgeTokens
  })
  const checks = {
    ...metered && {accounting:completeUsage, totalBudget:previousTotalTokens > 0 &&
      meanTotalTokens > 0 && meanTotalTokens <= previousTotalTokens &&
      meanDeliveryTokens > 0 && meanDeliveryTokens <= previousDeliveryTokens},
    completePanel:coverage && groups.every(g=>g.requestedModel && g.modelVerified && quality(g).model === g.requestedModel),
    objective:groups.every(g => objective(g, quality(g).scores)),
    submissions:rows.every(observed),
    initialObjective:groups.every(g => objective(g, quality(g).submissions?.[0]?.scores)),
    firstApproval:firstApprovals >= Math.ceil(rows.length * 7/8),
    telemetry:rows.every(measuredWriter),
    tokens:meanWriterTokens > 0 && meanWriterTokens <= 279339 && meanWriterTokens <= previousWriterTokens &&
      baseline.every(r => positive(r?.writerTokens)),
    delivery:groups.every(g => g.complete && g.pass && verified(quality(g))),
    scope:rows.every(r => r.stops?.length && r.stops.every(s=>s.gap === false) && r.error !== 'Protected content changed'),
    architecture:rows.every(r => r.blind?.architecture === 4) && previousArchitecture !== null && architecture >= previousArchitecture,
    latency:stats.meanMs > 0 && stats.meanMs <= 130000 && stats.meanMs < previousMs,
  }
  return {pass:Object.values(checks).every(Boolean),checks,targetMs:130000,
    meanTotalTokens, previousTotalTokens, meanDeliveryTokens, previousDeliveryTokens,
    targetWriterTokens:279339, meanWriterTokens, previousWriterTokens,
    firstApprovals, requiredFirstApprovals:Math.ceil(rows.length * 7/8),
    meanTelemetry, tokenEfficiency, pairs, architecture,previousArchitecture,previousMs,...stats,summary}
}

function load(path) {
  const report = JSON.parse(readFileSync(path,'utf8'))
  if (report.dry !== false || !report.groups?.length) throw Error('Expected a live report')
  return report.groups
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const {values,positionals} = parseArgs({allowPositionals:true,options:{
      reference:{type:'string'}, 'blind-reference':{type:'string'},
    }})
    if (!values.reference || !positionals.length) throw Error('Provide --reference FILE [--blind-reference FILE] REPORT ...')
    const result = performanceReport(positionals.flatMap(load),load(values.reference),
      values['blind-reference'] ? load(values['blind-reference']) : undefined)
    console.log(JSON.stringify(result,null,2))
    if (!result.pass) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
