export function applyEvent(job, event) {
  if (event.sequence <= job.sequence) return job
  const { phase, sequence } = event
  return { ...job, phase, sequence }
}
