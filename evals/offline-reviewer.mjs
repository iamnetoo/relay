// A deterministic stand-in for the inspector in the offline exercise.
// These transformations are only appropriate for the synthetic fixtures.
import { readFileSync } from 'node:fs'

const { reviewId, changes } = JSON.parse(readFileSync(0, 'utf8'))
const findings = []
for (const { id, text } of changes) {
  const replacement = text
    .replace(/^\/\/ Return (?:the|a) [^\n]*\n/gm, '')
    .replace(/^const (\w+) = x => x\n([\s\S]*?)\b\1\((\w+)\)/m, '$2$3')
    .replace(/(\w+\.\w+) \? true : false/g, 'Boolean($1)')
    .replace(/^  if \(false\) return [^\n]+\n/gm, '')
  if (replacement !== text) findings.push({ id, reason: 'Redundant code in the fixture', replacement })
}
console.log(JSON.stringify({ reviewId, reviewed: changes.map(c => c.id), findings }))
