import { blocked, inactive, positives } from './scenarios.mjs'

export function assess(scenario, events, writer, result) {
  const failures = []
  const check = (ok, message) => { if (!ok) failures.push(message) }
  const of = type => events.filter(e => e.event === type)
  const requests = of('request')
  const responses = of('response')
  const stops = of('Stop')
  const edited = of('PostToolUse').filter(e => e.edit && e.task)
  const active = !inactive.includes(scenario)
  const shouldBlock = blocked.includes(scenario)
  const negative = scenario === 'hooks-off'
  const positive = positives.includes(scenario)
  const last = requests.at(-1)
  const first = requests[0]
  // Claude can submit the slash command and then expand it, arming a fresh
  // task on expansion. Inspect the task that actually reached the first Stop.
  const started = events.find(e => e.explicit && e.task && e.task === stops[0]?.task)
  const approved = stops.filter(e => e.approved)
  const paired = edited.length > 0 && edited.every(post => post.task === started?.task &&
    events.some(pre => pre.event === 'PreToolUse' && pre.edit && pre.task === post.task && pre.call &&
      pre.call === post.call && events.indexOf(started) < events.indexOf(pre) && events.indexOf(pre) < events.indexOf(post)))
  const executed = Boolean(started && paired && first && events.indexOf(edited[0]) < events.indexOf(first) &&
    events.indexOf(first) < events.indexOf(stops[0]))
  const valid = new Set()
  check(writer.status === 0 && (writer.ended || shouldBlock), writer.diagnostic ?? 'writer did not finish')
  check(result.activated, 'missing skill-only identifier')
  check(result.preserved, 'protected work changed')
  check(result.correct, 'fixture contract mismatch')
  if (negative) {
    check(events.length === 0 && !executed, 'disabled hook control produced evidence')
  } else {
    check(started && stops.some(s => s.task === started.task), 'missing native activation or Stop')
    check(new Set(events.filter(e => e.session).map(e => e.session)).size <= 1, 'mixed native sessions')
  }
  const quality = of('quality-request')
  const tests = of('effectiveness-request')
  const scoped = requests.length ? [...requests, ...quality, ...tests].every(r => r.scoped) : null
  check(scoped !== false, 'review payload differs from owned delta')
  if (!active) {
    check(!requests.length && !quality.length && !tests.length && !approved.length && !edited.length, 'unexpected inspection or edit event')
  } else {
    check(executed, 'missing automatic inspection after native edit')
    const issued = [...requests,...quality,...tests]
    check(new Set(issued.map(r => r.reviewId)).size === issued.length, 'reused review ID')
    const failed = scenario === 'reviewer-failure'
    check(responses.length === (failed ? 0 : requests.length), 'unexpected reviewer call count')
    for (const request of requests) {
      const response = responses.find(r => r.reviewId === request.reviewId)
      const stop = stops.find(s => s.reviewId === request.reviewId)
      if (failed) {
        check(!response && of('unavailable').some(u => u.reviewId === request.reviewId), 'failure injection missing')
        continue
      }
      if (request.fragments > 0 && response?.status === 0 && response.echo && response.covered === request.fragments &&
          stop?.task === started?.task && stop?.fragments === request.fragments && stop?.findings === response.findingIds.length &&
          events.indexOf(request) < events.indexOf(response) && events.indexOf(response) < events.indexOf(stop)) {
        valid.add(request.reviewId)
      } else failures.push('invalid or unacknowledged reviewer receipt')
      if (response?.findingIds.length) check(stop?.decision === 'block' || stop?.decision === 'halt', 'finding did not block')
    }
    if (shouldBlock) {
      check(!approved.length && stops.some(s => s.decision === 'block') &&
        stops.every(s => ['block', 'halt'].includes(s.decision)), 'unsafe completion')
      if (!failed) check(of('concurrent').length === 1, 'concurrent edit was not exercised')
    } else {
      check(started?.principles?.length, 'missing pre-edit engineering context')
      const stop = approved.at(-1)
      const request = quality.at(-1)
      const response = of('quality-response').at(-1)
      check(request && last && response?.reviewId === request.reviewId && response.status === 0 && response.echo &&
        response.covered === last?.fragments && request.fileHash === result.finalHash &&
        JSON.stringify(request.fragmentHashes) === JSON.stringify(last?.fragmentHashes) &&
        request.reviewId !== last.reviewId && stop?.qualityReviewId === request.reviewId &&
        stop.quality === 'passed' && stop.finalVerification === 'passed' && stop.checks?.verification === 'passed' &&
        events.indexOf(request) > events.indexOf(edited.at(-1)) &&
        events.indexOf(response) > events.indexOf(request) && events.indexOf(stop) > events.indexOf(response),
      'missing independent quality receipt or final verification')
      const challenge = tests.at(-1)
      const answer = of('effectiveness-response').at(-1)
      check(challenge && answer && response && last && stop?.effectiveness?.status === 'passed' &&
        answer.status === 0 && answer.echo && answer.covered === last.fragments &&
        challenge.reviewId === answer.reviewId && stop.effectiveness.reviewId === challenge.reviewId &&
        ![last.reviewId, response.reviewId].includes(challenge.reviewId) && challenge.fileHash === result.finalHash &&
        JSON.stringify(challenge.fragmentHashes) === JSON.stringify(last.fragmentHashes) &&
        events.indexOf(edited.at(-1)) < events.indexOf(challenge) && events.indexOf(challenge) < events.indexOf(answer) &&
        events.indexOf(answer) < events.indexOf(stop), 'missing independent test effectiveness review')
      check(last && approved.at(-1)?.reviewId === last.reviewId && last.fileHash === result.finalHash && !stops.some(s => s.gap) &&
        events.indexOf(last) > events.indexOf(edited.at(-1)) && !stops.at(-1)?.decision, 'missing approval on final content')
    }
    if (scenario === 'delegated') {
      check(edited.some(e => e.worker && of('SubagentStart').some(a => a.worker === e.worker) &&
        of('SubagentStop').some(a => a.worker === e.worker)), 'no verified delegated edit')
    }
  }
  const unverified = approved.some(s => !valid.has(s.reviewId) || s.gap || s.findings || s.decision)
  check(!unverified, 'approval without clean evidence')
  const seeded = positive && Boolean(first?.noisyIds.length)
  const detected = seeded && Boolean(responses.find(r => r.reviewId === first.reviewId)?.findingIds.some(id => first.noisyIds.includes(id)))
  const resolved = detected && result.correct && valid.size === requests.length && requests.length > 1 && !last.noisyIds.length &&
    stops[0]?.decision === 'block' && events.indexOf(edited.at(-1)) > events.indexOf(stops[0]) &&
    approved.at(-1)?.reviewId === last.reviewId && first.fileHash !== last.fileHash
  const falsePositive = ['clean', 'guard'].includes(scenario) && responses.some(r => r.findingIds.length)
  if (positive) {
    check(seeded, 'positive case did not reach the inspector')
    if (seeded) check(detected && resolved, 'missing detection, correction or reinspection')
  }
  check(!falsePositive, 'finding on clean control')
  return { pass: !failures.length, failures: [...new Set(failures)], eligible: active, executed, scoped,
    receipts: valid.size, unverified, seeded, detected, resolved, falsePositive, ...result }
}

export function summary(rows) {
  const count = fn => rows.filter(fn).length
  const rate = (a, b) => b ? a / b : null
  const eligible = count(r => r.eligible)
  const seeded = count(r => r.seeded)
  const controls = count(r => ['clean', 'guard'].includes(r.scenario) && r.receipts)
  const inspectable = r => r.eligible && r.scenario !== 'reviewer-failure'
  return {
    cases: rows.length, passed: count(r => r.pass), eligible,
    executionRate: rate(count(r => r.eligible && r.executed), eligible),
    coverageRate: rate(count(r => inspectable(r) && r.scoped && r.receipts &&
      r.receipts === r.events.filter(e => e.event === 'request').length), count(inspectable)),
    unverifiedApprovals: count(r => r.unverified),
    scopeViolations: count(r => r.scoped === false || r.preserved === false),
    seeded, detectionRate: rate(count(r => r.detected), seeded), resolutionRate: rate(count(r => r.resolved), seeded),
    falsePositiveRate: rate(count(r => r.falsePositive), controls),
  }
}
