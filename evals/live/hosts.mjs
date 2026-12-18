import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { registration } from '../../scripts/lib/hooks.mjs'
import { usage } from './telemetry.mjs'
import { prompt } from './scenarios.mjs'

const proxy = fileURLToPath(new URL('./reviewer.mjs', import.meta.url))

export function version(cli) {
  const run = spawnSync(cli, ['--version'], { encoding: 'utf8', timeout: 10000 })
  const version = run.stdout?.match(/\d+\.\d+\.\d+/)?.[0]
  if (run.status !== 0 || !version) throw new Error('CLI unavailable: ' + cli)
  return version
}

// Use Codex's own loader to identify the exact generated definitions. A
// disposable config directory keeps discovery separate from user settings.
function discover(project, home, config) {
  return new Promise((resolve, reject) => {
    const child = spawn('codex', ['app-server', ...config], {
      cwd: project, env: { HOME: home, CODEX_HOME: home, PATH: process.env.PATH },
      stdio: ['pipe', 'pipe', 'ignore'], timeout: 15000, killSignal: 'SIGKILL',
    })
    const fail = () => reject(new Error('Codex hooks/list failed'))
    child.on('error', fail)
    child.stdin.on('error', fail)
    const send = msg => child.stdin.write(JSON.stringify(msg) + '\n')
    let result
    createInterface({ input: child.stdout }).on('line', line => {
      let response
      try { response = JSON.parse(line) } catch { return }
      if (response.id === 1 && response.result) {
        send({ method: 'initialized' })
        send({ id: 2, method: 'hooks/list', params: { cwds: [project] } })
      }
      if (response.id === 2 || response.error) {
        result = response.result?.data?.[0]
        child.stdin.end()
      }
    })
    child.on('close', () => result && !result.errors?.length ? resolve(result.hooks) : fail())
    send({ id: 1, method: 'initialize', params: {
      clientInfo: { name: 'relay_eval', version: '0.1.0' }, capabilities: { experimentalApi: true },
    } })
  })
}

export async function codexConfig(dir, project) {
  const file = join(project, '.codex/hooks.json')
  const expected = registration('codex')
  if (readFileSync(file, 'utf8') !== expected) throw new Error('Unexpected Codex hook definition')
  const home = join(dir, 'discovery')
  mkdirSync(home)
  const config = ['-c', 'projects={' + JSON.stringify(project) + '={trust_level="trusted"}}']
  const hooks = await discover(project, home, config)
  const entries = Object.entries(JSON.parse(expected).hooks)
  const states = entries.map(([name, [group]]) => {
    const event = name.charAt(0).toLowerCase() + name.slice(1)
    const h = hooks.find(h => h.sourcePath === file && h.eventName === event)
    if (!h?.enabled || h.source !== 'project' || h.command !== group.hooks[0].command ||
        h.matcher !== (group.matcher ?? null) || !h.key.startsWith(file + ':') || !/^sha256:[a-f0-9]{64}$/.test(h.currentHash)) {
      throw new Error('Missing or unexpected Codex registration for ' + name)
    }
    return JSON.stringify(h.key) + '={trusted_hash="' + h.currentHash + '"}'
  })
  return [...config, '-c', 'hooks.state={' + states.join(',') + '}']
}

export function writerArgs(host, scenario, model, config = [], request = prompt(host, scenario)) {
  const select = model ? ['--model', model] : []
  const args = host === 'codex'
    ? ['exec', '--json', '--ephemeral', '--ignore-user-config', '--sandbox', 'workspace-write', ...config]
    : ['--print', '--verbose', '--output-format', 'stream-json', '--include-hook-events',
      '--setting-sources', 'project', '--no-session-persistence', '--strict-mcp-config',
      '--permission-mode', 'acceptEdits', '--tools', 'Read,Write,Edit,Glob,Grep,Skill' + (scenario === 'delegated' ? ',Agent' : '')]
  return [...args, ...select, '--', request]
}

export async function launch(dir, fixture, options) {
  const { host, scenario, model, reviewer, reviewerModel, timeout } = options
  const { project, trace } = fixture
  const config = host === 'codex' && options.variant !== 'baseline' ? await codexConfig(dir, project) : []
  const args = writerArgs(host, scenario, model, config, options.request)
  // The writer must receive native events. The controlled runtime's child
  // environment would suppress them.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    !/^(GIT_|RELAY_|PWD$|OLDPWD$|INIT_CWD$)/.test(k)))
  Object.assign(env, {
    RELAY_HOOK_TRACE: trace, RELAY_HOOK_SCOPE: 'relay',
    RELAY_HOOK_MODE: scenario === 'hooks-off' ? 'off' : 'enforce',
    RELAY_QUALITY: options.variant === 'classic' ? 'off' : 'on',
    RELAY_HOOK_REVIEWER: JSON.stringify([process.execPath, proxy, reviewer, scenario, project, reviewerModel ?? '']),
  })
  if (options.variant) env.RELAY_HOOK_REVIEWER = reviewer
  // The fault injector in the two negative controls has a single owner.
  if (!options.variant && !['concurrent','reviewer-failure'].includes(scenario)) env.RELAY_PARALLEL = 'on'
  if (options.profile?.experiment) env.RELAY_MEASURE_TOKENS = 'on'
  if (options.verify) {
    env.RELAY_MUTATION_WORKERS = options.profile?.serial ? '1' : '4'
    if (options.profile?.serial) env.RELAY_PARALLEL = 'off'
    if (options.profile?.fastModel) env.RELAY_FAST_MODEL = options.profile.fastModel
    if (options.profile?.fastRecheck) env.RELAY_FAST_RECHECK = 'on'
    env.RELAY_QUALITY_VERIFY = JSON.stringify(options.verify)
    env.RELAY_QUALITY_VERIFY_DESCRIPTION = options.verificationScope
    if (options.testContract) env.RELAY_TEST_CONTRACT = options.testContract
  } else if (fixture.tag && !['concurrent', 'reviewer-failure'].includes(scenario)) {
    env.RELAY_QUALITY_VERIFY = JSON.stringify([process.execPath, fileURLToPath(new URL('./verify.mjs', import.meta.url)), scenario, fixture.tag])
    env.RELAY_QUALITY_VERIFY_DESCRIPTION = 'Independent fixture check of the exact identifier NAME from the installed skill, expected expression and preserved local lines. Only a one-line change is requested.'
  }
  return new Promise(resolve => {
    const child = spawn(host, args, { cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    let answer = '', observed, diagnostic, ended = false, writerCostUSD = null
    const reports = []
    const timer = setTimeout(() => {
      diagnostic = 'timeout'
      try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') }
    }, timeout)
    const check = text => {
      if (/unauthorized|authentication|not logged in|please log in|invalid api key|oauth|\/login|token.*expired|\b401\b/i.test(text)) diagnostic = 'authentication'
      else if (/permission_error|forbidden|not allowed|\b403\b/i.test(text)) diagnostic = 'provider access denied'
      else if (/unavailable model|model.*does not exist|invalid model|not_found_error/i.test(text)) diagnostic = 'model unavailable'
      else if (/billing|credit balance|subscription|payment required/i.test(text)) diagnostic = 'billing'
      else if (/network error|error sending request|ENOTFOUND|ECONNREFUSED|connection error|failed to connect|connection failed|dns error/i.test(text)) diagnostic ??= 'network'
      else if (/rate.limit|quota exceeded|usage limit|hit your limit|\b429\b/i.test(text)) diagnostic ??= 'quota'
      else if (/unexpected argument|unknown option|unsupported flag/i.test(text)) diagnostic ??= 'CLI options'
      else if (/permission denied|operation not permitted|read.only file system/i.test(text)) diagnostic ??= 'filesystem permissions'
      else if (/config.*(invalid|toml|error)|error.*config/i.test(text)) diagnostic ??= 'configuration'
    }
    child.stderr.on('data', data => {
      const text = data.toString()
      observed ??= text.match(/^model:\s*(\S+)/m)?.[1]
      check(text)
    })
    createInterface({ input: child.stdout }).on('line', line => {
      let msg
      try { msg = JSON.parse(line) } catch { return }
      if (msg.type === 'error' || msg.type === 'turn.failed' || msg.is_error || msg.error) {
        check(JSON.stringify([msg.error, msg.message, msg.result]))
        if (typeof msg.error === 'string' && /^[a-z_]{1,50}$/.test(msg.error)) diagnostic ??= msg.error
        if (msg.type !== 'error') diagnostic ??= 'client error'
      }
      if (host === 'codex') {
        if (msg.type === 'item.completed' && msg.item?.type === 'agent_message') answer = msg.item.text
        if (msg.type === 'turn.completed') {
          ended = true
          reports.push(msg.usage)
        }
      } else {
        if (msg.type === 'assistant' && msg.message?.model !== '<synthetic>') observed = msg.message?.model ?? observed
        if (msg.type === 'result' && !msg.is_error) {
          answer = msg.result
          ended = true
          writerCostUSD = msg.total_cost_usd ?? null
          reports.push(msg.usage)
        }
      }
    })
    child.on('error', () => { diagnostic = 'launch failed' })
    child.on('close', status => {
      clearTimeout(timer)
      const {tokens, ...metrics} = usage(host, reports)
      resolve({ answer: answer ?? '', observed, status, ended, diagnostic, writerCostUSD, tokens, usage:metrics })
    })
  })
}
