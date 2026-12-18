import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { variants } from './compare.mjs'

const sum = numbers => numbers.reduce((a,b) => a + b, 0)
const mean = numbers => numbers.length && numbers.every(Number.isFinite) ? sum(numbers) / numbers.length : null
const blind = row => row.blind ? mean([row.blind.architecture,row.blind.simplicity,row.blind.tests]) : null
const metrics = {
  correctness: row => row.scores.correctness,
  mutationScore: row => row.scores.mutationScore,
  blind,
  durationMs: row => row.durationMs,
  writerTokens: row => row.writerTokens,
}

function totals(rows) {
  const scores = rows.map(r => r.scores)
  const hidden = sum(scores.map(s => s.hidden))
  const failures = sum(scores.map(s => s.failures.length))
  const mutants = sum(scores.map(s => s.mutants))
  const surviving = sum(scores.map(s => s.surviving.length))
  return {
    implementations: rows.length,
    approved: rows.filter(r => r.evidence && !r.error && r.scores.pass).length,
    functionalPasses: scores.filter(s => s.publicPass && !s.failures.length).length,
    validTestSuites: scores.filter(s => s.validTests).length,
    regressions: sum(scores.map(s => s.regressions)),
    hidden, passed: hidden - failures, mutants, killed: mutants - surviving,
    means: Object.fromEntries(Object.entries(metrics).map(([key,get]) => [key,mean(rows.map(get))])),
  }
}

// Each unit is one writer model on one task and seed. Neither the individual
// probes nor the blind dimensions are independent model runs.
function paired(groups, left, right) {
  const pairs = groups.map(g => [g[left],g[right]])
  const delta = get => pairs.flatMap(([a,b]) =>
    Number.isFinite(get(a)) && Number.isFinite(get(b)) ? [get(a)-get(b)] : [])
  return Object.fromEntries(Object.entries(metrics).map(([key,get]) => {
    const differences = delta(get)
    return [key, {
      pairs: differences.length, meanDelta: mean(differences),
      higher: differences.filter(v => v > 0).length, equal: differences.filter(v => v === 0).length,
      lower: differences.filter(v => v < 0).length,
    }]
  }))
}

function breakdown(rows) {
  return {
    groups: rows.length,
    variants: Object.fromEntries(variants.map(v => [v,totals(rows.map(g => g[v]))])),
    qualityMinusBaseline: paired(rows,'quality','baseline'),
    qualityMinusClassic: paired(rows,'quality','classic'),
    classicMinusBaseline: paired(rows,'classic','baseline'),
  }
}

export function summarize(groups) {
  const all = [], complete = [], incomplete = []
  const fingerprints = new Map()
  const keys = new Set()
  const qualityOnly = groups.some(g => g.qualityOnly)
  if (qualityOnly && !groups.every(g => g.qualityOnly)) throw Error('Separate quality-only and three-arm comparisons')
  let verified = 0
  for (const g of groups) {
    if (!g.fingerprint || !g.task || g.task === 'policy') throw Error('Use JavaScript benchmark groups only')
    const key = JSON.stringify([g.host,g.requestedModel,g.reviewer,g.task,g.iteration])
    if (keys.has(key)) throw Error('Duplicate comparison ' + key)
    keys.add(key)
    const sample = g.task + '/' + g.iteration
    if (fingerprints.has(sample) && fingerprints.get(sample) !== g.fingerprint) throw Error('Mismatched workload ' + sample)
    fingerprints.set(sample,g.fingerprint)
    if (qualityOnly) {
      const [row] = g.rows
      if (g.rows.length !== 1 || row.variant !== 'quality') throw Error('Invalid quality-only group')
      if (g.modelVerified) verified++
      const scored = !!row.scores?.hidden
      if (scored) all.push(row)
      const final = row.stops?.findLast(s => s.approved)
      if (scored && g.complete && row.evidence && !row.error && final?.effectiveness?.status === 'passed' &&
          final.finalVerification === 'passed') {
        complete.push(row)
      } else {
        incomplete.push({host:g.host,model:g.requestedModel,task:g.task,iteration:g.iteration,scored,
          reason:g.error ?? row.error ?? 'incomplete evidence'})
      }
      continue
    }
    const rows = Object.fromEntries(g.rows.map(r => [r.variant,r]))
    const models = new Set(g.rows.map(r => r.model).filter(Boolean))
    const mismatch = models.size > 1
    const scored = !mismatch && g.rows.length === variants.length && variants.every(v => rows[v]?.scores?.hidden)
    if (scored) all.push(rows)
    if (scored && g.complete && variants.every(v => rows[v].evidence && rows[v].blind && !rows[v].error)) {
      complete.push(rows)
      if (g.modelVerified) verified++
    } else {
      incomplete.push({ host:g.host, model:g.requestedModel, task:g.task, iteration:g.iteration,
        scored, reason:g.error ?? g.rows.find(r => r.error)?.error ?? 'incomplete evidence',
        unapproved:g.rows.filter(r => !r.evidence || r.error).map(r => r.variant) })
    }
  }
  if (qualityOnly) {
    const histories = groups.map(g => (g.rows[0].stops ?? []).map(s => s.effectiveness).filter(Boolean))
    const trials = histories.flat()
    const initial = groups.flatMap(g => {
      const row = g.rows[0]
      const first = row.submissions?.[0]
      if (first?.attempt !== 1 || !first.scores?.hidden) return []
      return [{ scores:first.scores, evidence:first.approved && row.stops?.[0]?.approved }]
    })
    return { attempted:groups.length, modelVerified:verified, incomplete,
      firstPass:totals(initial),
      allScored:totals(all), completedOnly:totals(complete),
      localTrials:{reached:histories.filter(h => h.length).length,
        reviews:trials.filter(t => t.reviewId).length,
        rechecks:trials.filter(t => t.rechecking > 0).length,
        passed:trials.filter(t => t.status === 'passed').length,
        pending:trials.filter(t => t.status === 'pending').length,
        blocked:trials.filter(t => t.status === 'blocked').length,
        rejected:sum(trials.map(t => t.rejected)), survived:sum(trials.map(t => t.survived)),
        invalid:sum(trials.map(t => t.invalid))} }
  }
  return { attempted: groups.length, modelVerified: verified, incomplete,
    allScored: breakdown(all), completedOnly: breakdown(complete) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const paths = process.argv.slice(2)
    if (!paths.length) throw Error('Provide one or more live report paths')
    const groups = paths.flatMap(path => {
      const report = JSON.parse(readFileSync(path,'utf8'))
      if (report.dry !== false || !report.groups?.length) throw Error('Expected a live comparison report')
      return report.groups
    })
    console.log(JSON.stringify(summarize(groups), null, 2))
  } catch (error) {
    process.exitCode = 2
    console.error(error.message)
  }
}
