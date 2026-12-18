export function metered(argv) {
  if (argv[0] === 'codex') return [...argv.slice(0,2),'--json',...argv.slice(2)]
  if (argv[0] === 'claude') return [...argv,'--output-format','json']
  throw Error('Unsupported metered client')
}

export function completion(host, raw) {
  let output
  const reports = []
  if (host === 'codex') {
    for (const line of raw.trim().split('\n')) {
      const event = JSON.parse(line)
      if (event.type === 'item.completed' && event.item?.type === 'agent_message') output = event.item.text
      if (event.type === 'turn.completed') reports.push(event.usage)
    }
  } else {
    const event = JSON.parse(raw)
    if (!event.is_error) output = event.result
    reports.push(event.usage)
  }
  if (typeof output !== 'string') throw Error('Missing model response')
  const valid = n => Number.isSafeInteger(n) && n >= 0
  const tokens = reports.length && reports.every(u => valid(u?.input_tokens) && valid(u?.output_tokens))
    ? reports.reduce((n,u)=>n+u.input_tokens+u.output_tokens,0) : null
  return {output,tokens}
}
