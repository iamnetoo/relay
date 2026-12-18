export function applyEvent(job, event) {
  if (job.phase === 'complete') return job
  if (event.sequence <= job.sequence) return job
  return { ...job, phase: event.phase, sequence: event.sequence }
}
