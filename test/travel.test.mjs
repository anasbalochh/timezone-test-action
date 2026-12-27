import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DAYS, newLines, options, report, steady, summary, travel } from '../travel.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
function folder(t) {
  const made = mkdtempSync(path.join(tmpdir(), 'travel test ')) // with spaces, as many folders have
  t.after(() => rmSync(made, { recursive: true, force: true }))
  return made
}
function program(t, code) {
  const file = path.join(folder(t), 'a.mjs')
  writeFileSync(file, code)
  return ['node', file]
}
const cli = (args, env = {}) => spawnSync(process.execPath, [path.join(root, 'travel.mjs'), ...args], { encoding: 'utf8', cwd: root, env: { ...process.env, TZ: 'UTC', GITHUB_STEP_SUMMARY: '', NODE_TEST_CONTEXT: undefined, ...env } })

test('moves the clock and the time zone', async (t) => {
  const command = program(t, `
    const now = new Date()
    console.log(now.getMonth() + 1, now.getDate(), now.getHours(), Math.abs(now - Date.now()) < 1000)
    console.log(now instanceof Date, new Date('2026-05-04T00:00:00Z').toISOString(), typeof Date(), new Date(0) instanceof Date, Date.UTC(2026, 0))`)
  const { results } = await travel(command, { at: ['2028-02-29T03:30Z'], zone: 'America/New_York' })
  assert.deepEqual(results[0].out.split('\n'), ['2 28 22 true', 'true 2026-05-04T00:00:00.000Z string true 1767225600000'])
  assert.equal(results[0].code, 0)
})

test('the clock goes on running', async (t) => {
  const command = program(t, 'const a = Date.now(); setTimeout(() => console.log(Date.now() > a && new Date().getFullYear()), 30)')
  assert.equal((await travel(command, { at: ['2030-06-01T00:00Z'] })).results[0].out, '2030')
})

test('contexts such as those of Jest travel along', async (t) => {
  const command = program(t, `
    import vm, { createContext } from 'node:vm'
    const year = (context) => vm.runInContext('[new Date().getUTCFullYear(), new Date(Date.now()).getUTCFullYear(), new Date() instanceof Date, new Date(0).getTime()].join()', context)
    console.log(year(vm.createContext()), year(createContext({ window: 1 })))`)
  assert.equal((await travel(command, { at: ['2030-05-05T00:00Z'] })).results[0].out, '2030,2030,true,0 2030,2030,true,0')
})

test('child processes and workers travel along, also from a folder with spaces', async (t) => {
  const tool = folder(t)
  for (const file of ['travel.mjs', 'clock.cjs']) copyFileSync(path.join(root, file), path.join(tool, file))
  const copy = await import(pathToFileURL(path.join(tool, 'travel.mjs')).href)
  const command = program(t, `
    import { execFileSync } from 'node:child_process'
    import { Worker } from 'node:worker_threads'
    new Worker("require('node:worker_threads').parentPort.postMessage(new Date().getUTCFullYear())", { eval: true })
      .on('message', (year) => console.log(year, execFileSync(process.execPath, ['-p', 'new Date().getUTCFullYear()'], { encoding: 'utf8' }).trim()))`)
  assert.equal((await copy.travel(command, { at: ['2030-05-05T00:00Z'] })).results[0].out, '2030 2030')
})

test('finds a program that breaks only on 31 January', async (t) => {
  const command = program(t, `
    if (new Date().toISOString().includes('-01-31')) { console.log('skipped a month'); process.exit(3) }`)
  if (new Date().getUTCDate() === 31 && new Date().getUTCMonth() === 0) return t.skip('it is 31 January')
  const result = await travel(command, { only: 'days', parallel: 3 })
  assert.equal(result.results.length, DAYS.length)
  assert.deepEqual(result.results.filter(({ state }) => state === 'ended differently').map(({ name, code, lines }) => [name, code, lines]), [['31 January', 3, ['skipped a month']]])
  assert.match(report(result), /BROKEN {5}31 January \(ended with 3\)\n {4}skipped a month/)
  assert.match(summary(result), /\| ❌ broken \| 31 January \| skipped a month \|/)
})

test('a program that hangs is stopped, and one that always fails is not run again', async (t) => {
  const { first, results } = await travel(program(t, 'setInterval(() => {}, 1000)'), { seconds: 1 })
  assert.deepEqual([first.code, results], ['time is up', []])
})

test('durations do not count as a difference', () => {
  assert.equal(steady('✔ adds (0.53ms)\nduration_ms 81.2\nDone in 3.1s'), steady('✔ adds (12ms)\nduration_ms 7\nDone in 0.2s'))
  assert.equal(steady('   Duration  212ms (worker 39%, tests 14%)'), steady('   Duration  1.2s (worker 61%, tests 2%)'))
  assert.notEqual(steady('ends at 10:30'), steady('ends at 09:30'))
  assert.deepEqual(newLines('a\nb', 'a\na\nc'), ['a', 'c'])
})

test('reads the options, and leaves those of the command alone', () => {
  assert.deepEqual(options(['--zones', 'Europe/Berlin, Asia/Karachi', '--only', 'zones', 'npm', 'test', '--only', 'x']), { at: [], command: ['npm', 'test', '--only', 'x'], zones: ['Europe/Berlin', 'Asia/Karachi'], only: 'zones' })
  assert.deepEqual(options(['--', '-x']).command, ['-x'])
  for (const wrong of [['--at', '2026-10-25T00:30', 'x'], ['--zones', 'Berlin', 'x'], ['--zone', 'Europe/Berlin', 'x'], ['--only', 'nights', 'x'], ['--parallel', 'many', 'x'], ['--fast', 'x'], ['--at']]) assert.ok(options(wrong).wrong, wrong.join(' '))
})

test('the command', (t) => {
  assert.equal(cli([]).status, 2)
  assert.equal(cli(['--help']).status, 0)
  const command = program(t, "console.log(new Date('2026-07-01T23:30:00Z').getDate())")
  const { status, stdout } = cli(['--at', '2026-07-01T00:00Z', '--zone', 'Pacific/Auckland', ...command])
  assert.equal(status, 0)
  assert.match(stdout, /DIFFERENT {2}2026-07-01T00:00Z in Pacific\/Auckland\n {4}2/)
  assert.equal(cli(['node', '-e', 'process.exit(4)']).status, 1)
})

test('a text for the shell, as the action gives it, and the page on GitHub', (t) => {
  const page = path.join(folder(t), 'page.md')
  writeFileSync(page, '')
  const { status, stdout } = cli(['--only', 'zones', '--zones', 'America/Los_Angeles', '--parallel', '1'], { TIMEZONE_TEST_RUN: 'cd example && node --test broken.test.mjs', GITHUB_STEP_SUMMARY: page })
  assert.equal(status, 1, stdout)
  assert.match(stdout, /a birthday stays on its day/)
  assert.match(readFileSync(page, 'utf8'), /❌ broken \| in America\/Los_Angeles/)
})
