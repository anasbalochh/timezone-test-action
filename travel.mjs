#!/usr/bin/env node
// Runs a command in several time zones and on days that often break things, and shows where the result changes.
import { spawn } from 'node:child_process'
import { appendFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const HELP = `Usage: timezone-test [options] <command>

  timezone-test npm test
  timezone-test --only zones npx vitest run
  timezone-test --zones Europe/Berlin,Asia/Karachi npm test
  timezone-test --at 2026-10-25T00:30Z --zone Europe/Berlin node try.mjs

Runs the command as it is, then again in other time zones and on difficult days.
  --only zones|days   only the time zones, or only the difficult days
  --zones <a,b>       your own time zones instead of the four usual ones
  --at <time>         only your own moment (repeat for more), with --zone for its time zone
  --parallel <n>      how many at the same time (default 1: many tests share files or a port)
  --timeout <s>       for each run (default 600)

The time zone works for programs that read TZ; on Windows mainly Node.js. The clock moves in Node.js only.
Ends with 1 if a run ends differently from the first one, or if the first one fails.`

const ZONES = ['UTC', 'America/Los_Angeles', 'Asia/Kolkata', 'Pacific/Auckland']
export const DAYS = [
  { name: 'late evening in Los Angeles, already tomorrow in UTC', zone: 'America/Los_Angeles', at: '2026-06-16T06:30:00Z' },
  { name: 'early morning in Auckland, still yesterday in UTC', zone: 'Pacific/Auckland', at: '2026-06-15T19:30:00Z' },
  { name: 'New York, the night before the clocks go forward', zone: 'America/New_York', at: '2026-03-08T04:30:00Z' },
  { name: 'New York, the day on which the clocks go back', zone: 'America/New_York', at: '2026-11-01T04:30:00Z' },
  { name: '31 January', zone: 'UTC', at: '2026-01-31T12:00:00Z' },
  { name: '29 February', zone: 'UTC', at: '2028-02-29T12:00:00Z' },
  { name: '1 January 2027, still week 53 of 2026', zone: 'UTC', at: '2027-01-01T12:00:00Z' },
].map((one) => ({ ...one, kind: 'days' }))

/** Times and durations that differ in each run say nothing. */
export function steady(text) {
  return text.replace(/\x1b\[[\d;]*m/g, '').replaceAll('\r\n', '\n').replace(/^\s*(Duration|Time:|Start at)\s.*$/gm, '$1 #')
    .replace(/\b\d+(?:\.\d+)?\s?(ms|s|secs?|seconds)\b/g, '# $1')
    .replace(/(duration_ms|duration|Time:|Start at|Finished in|elapsed)[: ]+[\d:.]+/gi, '$1 #')
    .replace(/\bin \d+(\.\d+)?s\b/g, 'in #s').trimEnd()
}

function run(command, { zone, at }, seconds) {
  const env = { ...process.env }
  if (zone) env.TZ = zone
  if (at) {
    env.TRAVEL_TO = String(new Date(at).getTime())
    env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --require "${fileURLToPath(new URL('./clock.cjs', import.meta.url)).replaceAll('\\', '/')}"`.trim()
  }
  const windows = process.platform === 'win32'
  const quoted = typeof command === 'string' ? [command] : command.map((part) => (/[\s"&|<>^]/.test(part) ? `"${part.replaceAll('"', '\\"')}"` : part))
  return new Promise((resolve) => {
    const child = windows ? spawn(quoted.join(' '), { env, shell: true, windowsHide: true }) : typeof command === 'string' ? spawn(command, { env, detached: true, shell: true }) : spawn(command[0], command.slice(1), { env, detached: true })
    let out = ''
    let late = false
    const timer = setTimeout(() => {
      late = true
      if (windows) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true })
      else try { process.kill(-child.pid, 'SIGKILL') } catch { /* it has just ended */ }
    }, seconds * 1000)
    child.stdout.on('data', (data) => { out += data })
    child.stderr.on('data', (data) => { out += data })
    child.on('error', (error) => { clearTimeout(timer); resolve({ code: 'did not start', out: error.message }) })
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: late ? 'time is up' : code, out: steady(out) }) })
  })
}

/** Lines that one text has and the other hasn't, in order. */
export function newLines(before, after) {
  const count = new Map()
  for (const line of before.split('\n')) count.set(line, (count.get(line) ?? 0) + 1)
  return after.split('\n').filter((line) => { const left = count.get(line) ?? 0; count.set(line, left - 1); return left <= 0 && line.trim() })
}

/** Test files that run at the same time finish in any order. */
const isSame = (a, b) => !newLines(a, b).length && !newLines(b, a).length

/** `command` is a list of words, or a text for the shell. */
export async function travel(command, { only, at = [], zone, zones = ZONES, parallel = 1, seconds = 600 } = {}) {
  const trips = at.length ? at.map((one) => ({ name: `${one}${zone ? ` in ${zone}` : ''}`, zone, at: one, kind: 'own' })) : [...zones.map((one) => ({ name: `in ${one}`, zone: one, kind: 'zones' })), ...DAYS].filter(({ kind }) => !only || kind === only)
  const first = await run(command, {}, seconds)
  if (first.code !== 0) return { first, results: [] }
  const results = []
  let next = 0
  await Promise.all(Array.from({ length: Math.max(1, parallel) }, async () => {
    while (next < trips.length) {
      const index = next++
      const result = await run(command, trips[index], seconds)
      results[index] = { ...trips[index], ...result, state: result.code !== first.code ? 'ended differently' : isSame(first.out, result.out) ? 'same' : 'other output', lines: newLines(first.out, result.out) }
    }
  }))
  return { first, results }
}

export function options(args) {
  const found = { at: [], command: [] }
  const value = { '--zone': (v) => { found.zone = v }, '--at': (v) => found.at.push(v), '--only': (v) => { found.only = v }, '--zones': (v) => { found.zones = v.split(/[\s,]+/).filter(Boolean) }, '--parallel': (v) => { found.parallel = Number(v) }, '--timeout': (v) => { found.seconds = Number(v) } }
  let i = 0
  for (; i < args.length && args[i].startsWith('-'); i++) {
    if (args[i] === '--') { i++; break }
    if (args[i] === '--help' || args[i] === '-h') found.help = true
    else if (!value[args[i]]) return { ...found, wrong: `Unknown: ${args[i]}` }
    else if (args[i + 1] === undefined) return { ...found, wrong: `${args[i]} needs a value` }
    else value[args[i]](args[++i])
  }
  found.command = args.slice(i)
  const known = (zone) => { try { return Boolean(new Intl.DateTimeFormat('en', { timeZone: zone })) } catch { return false } }
  const at = found.at.find((one) => !/(Z|[+-]\d\d:?\d\d)$/.test(one) || Number.isNaN(Date.parse(one)))
  const zone = [found.zone, ...(found.zones ?? [])].find((one) => one !== undefined && !known(one))
  if (at) found.wrong = `"${at}" needs a time zone, such as 2026-10-25T00:30Z`
  else if (zone !== undefined) found.wrong = `"${zone}" is not a time zone, such as Europe/Berlin`
  else if (found.zone && !found.at.length) found.wrong = '--zone needs --at. For time zones only: --only zones --zones Europe/Berlin'
  else if (found.only && !['zones', 'days'].includes(found.only)) found.wrong = '--only can be zones or days'
  else if (found.parallel !== undefined && !(found.parallel >= 1)) found.wrong = '--parallel needs a number from 1'
  else if (found.seconds !== undefined && !(found.seconds > 0)) found.wrong = '--timeout needs seconds'
  return found
}

/** The lines worth showing: no call stack, no details of the error, no counts of test runners. */
const telling = (lines) => [...new Set(lines.filter((line) => !/^[\s⎯─]*$|^\s+at |^\s*[\[\]{}]*,?$|^ℹ |failing tests:|^test at |^\s+(generatedMessage|code|actual|expected|operator|diff): /.test(line)).map((line) => line.trimEnd().slice(0, 160)))]

const WORD = { same: 'same     ', 'other output': 'DIFFERENT', 'ended differently': 'BROKEN   ' }

export function report({ first, results }) {
  if (first.code !== 0) return `It already fails here and now (ended with ${first.code}), so there is nothing to compare:\n${first.out.split('\n').slice(-30).map((line) => `    ${line}`).join('\n')}`
  const text = ['Here and now: passes', '']
  const shown = new Map()
  for (const { name, state, code, lines } of results) {
    text.push(`${WORD[state]}  ${name}${state === 'ended differently' ? ` (ended with ${code})` : ''}`)
    if (state === 'same') continue
    const tell = telling(lines)
    const all = tell.join('\n')
    if (shown.has(all)) { text.push(`    as ${shown.get(all)}`); continue }
    shown.set(all, name)
    text.push(...tell.slice(0, 10).map((line) => `    ${line}`))
    if (tell.length > 10) text.push(`    … ${tell.length - 10} more lines`)
  }
  const broken = results.filter(({ state }) => state === 'ended differently').length
  text.push('', broken ? `${broken} of ${results.length} runs broke.` : `None of the ${results.length} runs broke.`)
  if (results.some(({ state }) => state === 'other output')) text.push('DIFFERENT is only a problem if the output should not depend on where or when it runs.')
  return text.join('\n')
}

/** The page of a run on GitHub. */
export function summary({ first, results }) {
  if (first.code !== 0) return '### Time zones and difficult days\n\nThe command already fails here and now, so there was nothing to compare.\n'
  const cell = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('|', '&#124;')
  const row = ({ name, state, lines }) => `| ${{ same: '✅', 'other output': '➖ other output', 'ended differently': '❌ broken' }[state]} | ${name} | ${state === 'ended differently' ? telling(lines).slice(0, 3).map((line) => cell(line.trim())).join('<br>') : ''} |`
  return `### Time zones and difficult days\n\n| | When or where | |\n|---|---|---|\n${results.map(row).join('\n')}\n`
}

/** npm starts this through a link. */
const started = () => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url) } catch { return false } }
if (started()) {
  const env = process.env
  const found = options(process.argv.slice(2))
  // The action hands over its command as one text, for the shell.
  const command = found.command.length ? found.command : env.TIMEZONE_TEST_RUN
  if (found.help || found.wrong || !command) { console.log(found.wrong ? `${found.wrong}\n\n${HELP}` : HELP); process.exit(found.help ? 0 : 2) }
  const result = await travel(command, found)
  console.log(report(result))
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary(result))
  if (result.first.code !== 0 || result.results.some(({ state }) => state === 'ended differently')) process.exitCode = 1
}
