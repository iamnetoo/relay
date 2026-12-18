#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { statSync } from 'node:fs'
import { bundle, install } from './lib/bundle.mjs'

try {
  const { values } = parseArgs({ options: {
    project: { type: 'string', default: process.cwd() },
    target: { type: 'string', default: 'all' },
    'dry-run': { type: 'boolean' },
    'no-hooks': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  } })
  if (values.help) {
    console.log('node scripts/install.mjs [--project DIR] [--target codex|claude|cursor|generic|all] [--dry-run] [--no-hooks]')
  } else {
    if (!statSync(values.project).isDirectory()) throw new Error('Select an existing project directory.')
    const files = bundle(values.target, { hooks: !values['no-hooks'] })
    console.log(install(files, values.project, values['dry-run']))
    if (files.has('.codex/hooks.json') || files.has('.claude/settings.json')) {
      console.log('Review before enabling hooks. Stop runs anti-slop, quality and test effectiveness reviews. Quality also receives committed references. A configured verifier can run on mutated copies. See docs/test-effectiveness.md.')
    }
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
