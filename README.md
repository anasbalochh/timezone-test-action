# timezone-test-action

Do your tests pass on 31 January? In Los Angeles? On the night the clocks change?

This GitHub Action, also a command, runs the tests you already have in other time zones and on difficult days, and shows what breaks. You don't change your tests.

[![test](https://github.com/anasbalochh/timezone-test-action/actions/workflows/test.yml/badge.svg)](https://github.com/anasbalochh/timezone-test-action/actions/workflows/test.yml)

```
$ npx github:anasbalochh/timezone-test-action npm test

Here and now: passes

same       in UTC
BROKEN     in America/Los_Angeles (ended with 1)
    ✖ a birthday stays on its day
      3 !== 4
same       in Asia/Kolkata
…
BROKEN     31 January (ended with 1)
    ✖ a plan is renewed in the next month
      2 !== 1
same       29 February

5 of 11 runs broke.
```

Shortened, from [this example](example/broken.test.mjs). Both tests pass on most days, in most of the world. [Here they are repaired](example/fixed.test.mjs).

## In GitHub Actions

```yaml
name: time zones
on:
  schedule:
    - cron: '0 6 * * 1' # every Monday
  workflow_dispatch:
jobs:
  timezones:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: 24
      - run: npm ci
      - uses: anasbalochh/timezone-test-action@v1
        with:
          run: npm test
```

Your tests run 12 times, so once a week is often enough for a slow suite. The page of the run shows a table with what broke and where.

| Input | Default | |
|---|---|---|
| `run` | `npm test` | The command that runs your tests |
| `only` | | `zones` or `days`. Empty runs both |
| `zones` | UTC, Los Angeles, Kolkata, Auckland | Your own, such as `Europe/Berlin, Asia/Karachi` |
| `parallel` | `1` | How many runs at the same time. Raise it if your tests don't share files, a port or a database |
| `timeout` | `600` | Seconds for each run |

## On your computer

```bash
# everything
npx github:anasbalochh/timezone-test-action npm test

# the time zones of your customers
npx github:anasbalochh/timezone-test-action --only zones --zones Europe/Berlin,Asia/Karachi npm test

# one moment, one place: the bug that a customer reported
npx github:anasbalochh/timezone-test-action --at 2026-10-25T00:30Z --zone Europe/Berlin node try.mjs
```

It needs Node.js 22 or newer and installs nothing else.

## What it tries

| | What it finds |
|---|---|
| **UTC, Los Angeles, Kolkata, Auckland** | Birthdays that move by a day, offsets that aren't whole hours |
| **Late evening in Los Angeles, early morning in Auckland** | "Today" in UTC is another day than for your user |
| **New York, before and on the days the clocks change** | Days of 23 and 25 hours |
| **31 January** | "Next month" lands in March |
| **29 February** | "In a year" doesn't exist |
| **1 January 2027** | Still week 53 of 2026 |

Each run says one of three things. `same`: nothing changed. `BROKEN`: the command ended differently, and the action fails. `DIFFERENT`: it ended well with another output, which is only a problem if the output should not depend on the day.

## What it works with

| | Time zones | Difficult days |
|---|---|---|
| `node --test` | Yes | Yes |
| Vitest | Yes | Yes, tried with forks, threads and vmThreads |
| Jest | Yes | Made for it, but not tried with Jest itself yet. [Tell me](https://github.com/anasbalochh/timezone-test-action/issues) how it goes |
| Python, Ruby, PHP and others | On Linux and Mac, if they read `TZ` | No, the clock moves in Node.js only |

- **Your database** and other servers keep their own clock.
- **Tests that set the time themselves**, with fake timers for example, keep that time. They still run in the other time zones.
- **It can only break what you test.** To look for date bugs in the code itself, there is [timezone-audit-skill](https://github.com/anasbalochh/timezone-audit-skill), for Claude Code, Codex and other agents.

## How it works

It sets `TZ` and loads [one small file](clock.cjs) into Node.js that moves `Date` to the chosen moment. From there the clock goes on running. Child processes, workers and separate contexts travel along. Then it compares each run with the first one, leaving out durations.

## Contributing

Is a difficult day missing, or does it do something wrong with your test runner? Open an issue with the output. Run our tests with `npm test`.

## License

[MIT](LICENSE)
