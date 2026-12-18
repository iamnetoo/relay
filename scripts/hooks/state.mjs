import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { digest } from '../runtime/workspace.mjs'

const day = 24 * 60 * 60 * 1000

// Project code and prompt text never supply filesystem names for session state.
export function sessionStore(project, host, session) {
  if (!session || typeof session !== 'string') throw new Error('Missing session id')
  const dir = join(tmpdir(), 'relay-hooks-' + (process.getuid?.() ?? 'user'))
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const stat = lstatSync(dir)
  if (!stat.isDirectory() || (process.getuid && (stat.uid !== process.getuid() || stat.mode & 0o077))) {
    throw new Error('Unsafe hook state directory')
  }
  const key = digest(JSON.stringify([project, host, session]))
  const file = join(dir, key + '.json')
  const lock = join(dir, key + '.lock')
  return function transact(update, sweep = false) {
    const until = Date.now() + 1800
    while (true) {
      try { mkdirSync(lock); break } catch (error) {
        if (error.code !== 'EEXIST' || Date.now() > until) throw new Error('Hook state busy')
        // A killed tool hook cannot release its lock. No external review runs
        // under this lock and tool hooks have a 30 second host timeout.
        const held = lstatSync(lock, { throwIfNoEntry: false })
        if (held && Date.now() - held.mtimeMs > 60000) {
          try { rmdirSync(lock) } catch (error) { if (error.code !== 'ENOENT') throw error }
          continue
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
      }
    }
    try {
      if (sweep) {
        for (const name of readdirSync(dir)) {
          if (!/^[0-9a-f]{64}\.json$/.test(name)) continue
          const path = join(dir, name)
          const stat = lstatSync(path, { throwIfNoEntry: false })
          if (stat && Date.now() - stat.mtimeMs > day) {
            try { unlinkSync(path) } catch (error) { if (error.code !== 'ENOENT') throw error }
          }
        }
      }
      const stat = lstatSync(file, { throwIfNoEntry: false })
      if (stat && (!stat.isFile() || stat.nlink !== 1)) throw new Error('Unsafe hook state')
      const state = stat ? JSON.parse(readFileSync(file, 'utf8')) : {}
      const result = update(state)
      if (state.task) {
        const tmp = file + '.' + randomUUID()
        writeFileSync(tmp, JSON.stringify(state), { mode: 0o600, flag: 'wx' })
        renameSync(tmp, file)
      } else if (stat) unlinkSync(file)
      return result
    } finally {
      rmdirSync(lock)
    }
  }
}
