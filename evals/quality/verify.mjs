import { candidate } from './fixture.mjs'

if (!candidate(process.cwd()).scores.validTests) process.exitCode = 1
