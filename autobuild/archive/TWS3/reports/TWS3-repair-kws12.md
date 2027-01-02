STATUS: DONE

KWS12 in small passes where PostgreSQL is not on the measuring machine, and the websites' text `rate_limited` is true for every cause. GitHub itself has not run this yet; I proved it on a copy of its setting (below).

## 1. GitHub's run 53254705276

**Cause.** `tools/kpi/sites/kws12.mjs` asked `statfs` for the folder PostgreSQL names. In ci.yml PostgreSQL is a container, so `/var/lib/postgresql/data` is not on the runner: ENOENT, and the run ended before it began.

**Change.**
- `freeOf(folder)` gives null on ENOENT alone; every other error still throws. `enoughDisk(rows, null)` says that the free space is not known and why, and the run goes on. The same words go into the detail of a recorded reading. With a folder that is there, the look and its refusal are as before.
- Test: "goes on where the folder of the database is not on this machine, and says so" (folder that does not exist, one that does, ENOTDIR still thrown, 0 free still refused).

**Other things that take the database to be here** (kws12*.{mjs,ts}, the test, server-base.mjs, tools/db/lib.mjs, against ci.yml):
- Signals go only to the measurement's own worker processes, never to PostgreSQL.
- `pg_ctlcluster` stands only in the words of an error. Nothing uses `su postgres`; `runuser` is used only as root and where it is there.
- psql takes PGHOST, PGUSER and PGPASSWORD from the environment; the workers take `localhost:5432` from .env.test, which is the port ci.yml opens.
- Superuser rights are needed (`session_replication_role`, `checkpoint`); PGUSER in ci.yml is `postgres`, the superuser of the container.
- So nothing else had to change. Other KPIs have the same `statfs` (experiments.mjs, totals.mjs, knowledge/tws5-speed.mjs). I left them: outside this order.

**Proof.** A second PostgreSQL 16 in a network of its own: port 5432, superuser `postgres` with a password over TCP, no `runuser`, 64 MB of /dev/shm, started with default settings (the tests' own setup then turns fsync off, as it does everywhere). A stand-in for psql answered `show data_directory` with `/var/lib/postgresql/data`; all else was the real psql. It was not Docker's image.
- sites-visits.test.ts: 11 passed, 60.35 s.
- `--only KWS12 --small`: "how much is free is not known, for the folder of the database is not on this machine", then 8 running jobs killed (8 inside their transaction), 19,049 page views, 1,926 visits and 2,086 sums right, exit 0, 55.7 s.
- The same test with six busy processes beside it on four cores: 11 passed, 78.24 s.

**Time.** The limit of the case is 240 s, which was never near. The slow run is explained, I believe: one trial took 92.8 s here. Its folding was over at 33 s, then it waited 38 s for the last automation job, and the longest such job had waited 61 s. A worker that takes an event pushes it 60 s ahead; killed before it hands the event on, it leaves it lying that long. The trial already put forward the queue's other waiting times, not this one. Now it does (kws12-run.ts, only where the plan is `hurried`; the whole run is unchanged). I did not see the slow run of step S16 itself, so that it had this cause is a conclusion. Since the change no run has waited so: 51 to 60 s without load. I changed nothing else for speed; no assertion and no number of the plan is less.

## 2. The text

`common:websites.rate_limited`: "This was done very often in a short time, so nothing was changed now. This says nothing about your website. Try again in a few minutes; it can take up to an hour."

- **Who uses it**: only `siteReason` (apps/client/src/views/websites/reason.ts), which no page calls yet. The code comes from `saveVersion` (30 a minute), the look behind a save, a yes and a private link (60 an hour), and 30 approvals or 30 withdrawals an hour (store.ts, risk-look.ts). Each throws before its change is kept, so "nothing was changed" holds.
- `pnpm i18n:test-language` was run; ar-XB.json has the one line.
- **Test corrected**: look-job.test.ts held "nothing was saved and nothing went online". It now asks for "nothing was changed now", for no named cause, for "This says nothing about your website", and for both waits as before.

## What was run

- `pnpm test tools/kpi/test/sites-visits.test.ts packages/server/test/sites/reasons.test.ts packages/i18n`: 3 files, 29 tests passed, 58.74 s. look-job.test.ts: 23 passed.
- sites-visits.test.ts alone, four times: 54.81, 54.43, 58.33 and 60.31 s, 11 passed each.
- `node tools/kpi/sites.mjs --only KWS12 --small`: exit 0, 58.3 s; 8 jobs killed, 7 inside their transaction; 19,049 page views right. The test plants the twice-folded page view, and it was found each time.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Lint first failed on the format of my new test; formatted, then passed.
- `pnpm verify` was not run, as ordered.

## Deviations:

The 60 s wait of a taken event was not in the order as such; it is the cause of the slow run the order asks about.

## Skipped:

GitHub's own run: it comes with the next push.

## For the chain session:

- **A run whose own process dies at once leaves its workers and its database behind** (a broken pipe or SIGKILL; an ordinary signal cleans up). It happened to me once, when I piped the output to a program that is not there. I ended those two workers and dropped that database, `erp_kws12_trial_16162`. I did not change this.
- `autobuild/state.json` and `autobuild/handoff/TWS3/github-green.sh` are changed in the working tree, not by me.
