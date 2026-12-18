export function applyEvent(job, event) {
  if (event.sequence <= job.sequence || job.phase === 'complete') return job
  const { phase, sequence } = event
  return { ...job, phase, sequence }
}
