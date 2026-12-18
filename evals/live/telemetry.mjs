// Preserve the historical input + output definition even for clients
// that report cache reads separately. Unknown usage stays unknown.
export function usage(host, reports) {
  const sum = field => reports.length && reports.every(r => Number.isSafeInteger(r?.[field]) && r[field] >= 0)
    ? reports.reduce((n, r) => n + r[field], 0) : null
  const inputTokens = sum('input_tokens')
  const outputTokens = sum('output_tokens')
  const cachedInputTokens = sum(host === 'codex' ? 'cached_input_tokens' : 'cache_read_input_tokens')
  const cacheWriteTokens = host === 'claude' ? sum('cache_creation_input_tokens') : null
  const tokens = inputTokens === null || outputTokens === null ? null : inputTokens + outputTokens
  return { inputTokens, cachedInputTokens, cacheWriteTokens, outputTokens, tokens }
}

// Merge concurrent recognized verification calls within the initial edit
// window. A missing post event makes the duration unknown.
function verification(calls, events, from, to) {
  const checks = calls.filter(e => e.toolKind === 'verify' && e.startedAt >= from && e.startedAt < to)
  let elapsed = 0, cursor = from
  for (const call of checks.sort((a,b) => a.startedAt - b.startedAt)) {
    const end = events.find(e => e.call === call.call && ['PostToolUse','PostToolUseFailure'].includes(e.event)
      && e.startedAt >= call.startedAt && e.startedAt <= to)
    if (!call.call || !end) return null
    elapsed += Math.max(0, end.startedAt - Math.max(cursor, call.startedAt))
    cursor = Math.max(cursor, end.startedAt)
  }
  return elapsed
}

export function writerTelemetry(events, start, end, writer) {
  const stops = events.filter(e => e.event === 'Stop')
  const calls = events.filter(e => e.event === 'PreToolUse')
  const first = stops[0]
  const last = stops.at(-1)
  const prompt = events.find(e => e.explicit && e.task === first?.task)
  const edit = calls.find(e => e.edit && e.task === first?.task)
  const data = {
    ...writer.usage,
    firstPassApproval: first ? Boolean(first.approved && !first.decision) : null,
    toolCalls: prompt ? calls.length : null,
    repeatedReads: prompt ? calls.filter(c => c.repeated && c.toolKind === 'read').length : null,
    repeatedCommands: prompt ? calls.filter(c => c.repeated && ['command','verify'].includes(c.toolKind)).length : null,
    contextHits: events.reduce((n,e) => n + (e.contextHits ?? 0), 0),
    setupMs:null, firstEditMs:null, explorationMs:null, implementationMs:null,
    verificationMs:null, correctionMs:null, tailMs:null,
  }
  if (!(start <= prompt?.startedAt && prompt.startedAt <= edit?.startedAt && edit.startedAt <= first?.startedAt)
      || !stops.every((s,i) => s.task === first.task && s.timings?.total >= 0 &&
        s.startedAt + s.timings.total <= (stops[i+1]?.startedAt ?? end))) return data
  data.setupMs = prompt.startedAt - start
  data.firstEditMs = edit.startedAt - start
  data.explorationMs = edit.startedAt - prompt.startedAt
  data.verificationMs = verification(calls, events, edit.startedAt, first.startedAt)
  if (data.verificationMs !== null) data.implementationMs = first.startedAt - edit.startedAt - data.verificationMs
  data.correctionMs = stops.slice(1).reduce((sum, s, i) =>
    sum + s.startedAt - stops[i].startedAt - stops[i].timings.total, 0)
  data.tailMs = end - last.startedAt - last.timings.total
  return data
}
