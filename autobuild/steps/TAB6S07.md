# TAB6S07 · KTB13: 1,000 generated versions and mails, with jobs killed on the way

## Outcome

One command says whether any mail of 1,000 came out wrong: "a mark lost or added, a changed link, another key changed, a mail doubled or lost with a killed job: 0 of 1,000" (the spec's KPI). It finds planted faults, so a 0 means something.

## Read

- `node autobuild/steps/tab6-needs.mjs tree` must exit 0 first
- autobuild/steps/TAB6-common.md
- tools/kpi/experiments.mjs: the head comment, the table `KPIS` (the entry `KTB10` with `apart: true` is the pattern), `DEADLINES_S`, the reading of the arguments (`--only`, `--fault`, `--histories`)
- tools/kpi/revenue.mjs and revenue-run.ts (a run with its own database, children, deadline, planted faults, its reading) and tools/kpi/test/revenue.test.ts
- tools/kpi/billing.mjs from "KB3" (~524) and billing-worker.ts (companies, notices, the inbox, a worker killed with SIGKILL while it had work)
- packages/server/src/jobs/billing-notice.ts; packages/server/src/experiments/kinds/{text,text-rules}.ts; packages/server/test/experiments/text-cases/golden-mails.json
- tools/checks/json-types.mjs (head, `ALLOWED`)

## Owns

- tools/kpi/{texts.mjs,texts-run.ts,texts-cases.ts,test/texts.test.ts} (new); the entry `KTB13` in tools/kpi/experiments.mjs; tools/checks/json-types.mjs only when a plain `postgres(` call cannot name `types: JSON_TYPES` (prefer to name it)

## Where it hangs, and why

KTB13 is an entry of the existing `tools/kpi/experiments.mjs` with a run of its own (`apart: true`), called as the spec says: `node tools/kpi/experiments.mjs --only KTB13 --gate`. **It is no suite of tools/accept/suites.json**: that list has 6 of its 12,600 s left, and no KTB of part 43 is in it. No limit there changes.

## The measurement

- **1,000 cases from a seed** (`--seed`, default 1), each one company, one notice and one generated wording:
  - the wording: 1 to 6 keys changed; words from a list of plain ones in several scripts, marks placed anywhere, lengths over the whole range; written by a generator that knows the rules and does **not** call text-rules.ts;
  - 200 of them have exactly one planted offence: a mark lost, doubled, misspelt; a link, **a link that only the filled-in name completes (`{{workspace}}.com`)**, a dot of another script; an address, a number, a price; a key of the other group or `billingMail.note`; a hidden character. The start of a real test must refuse each; put past the start (its row written by hand), no mail may carry it.
  - Company names hold `{{date}}`, `<b>`, `&`, Arabic and quotes.
- **The mails go through the real job** `billing.notice` in child processes, with the real `armFor` and the fake provider, which refuses a key with another payload (TAB6S04a). At least 100 companies have two to four readers.
- **At least 50 kills with SIGKILL** of a child that had sent some mails of a notice and not all; another child runs the notice again, as the queue does. **At least 10 of them with a changed wording between the two runs** (the test ended and the other version is in use), so that the provider answers 409 and the notice still ends as sent. A kill of an idle child does not count. Both numbers and the 409s seen are in the reading; fewer is an error of the measurement, not a value.
- **The judge** is code of its own (texts-cases.ts, pure). It works out what each **reader** must get from the case, golden-mails.json, the version stored for the unit and the run's own record of what it did and when (never from an answer of the product): the words of the unit's version; for a version with a planted offence the words of `a`, for every reader; in a case whose wording changed between two runs, the unit's version for the readers mailed before the kill and the words in use after the change for the others, and there two wordings in one company are right. It compares the subject, every part, the marks filled in, the button's link and the five shared texts, and counts mails per reader: exactly one.
- The value is the number of cases with anything wrong; target 0. The detail gives cases by kind, mails, readers, kills, kills with a changed wording, refused wordings, seconds.

## What makes it fast (about a minute on 4 CPUs)

One after another it cannot be: about 800 wordings, one open test for each group at a time, and a process keeps the open tests for 10 seconds. So:

- **Four lanes side by side, each with a private database** `erp_texts_kpi_1` to `_4`: one is made and migrated, the others are `create database … template` of it. A lane has a quarter of the cases, its own inbox folder, one parent and two child processes.
- **Three wordings in one test** (versions `b`, `c`, `d` beside `a`, shares of 2,500), and both groups at once: six wordings a round, about 34 rounds a lane. The drafts of all rounds are made first; from the id of its test each company's id is chosen with `drawArm` of `@erp/experiments` (`newId()` again until one falls to the version wanted), so no company is made that proves nothing. A winner that a round put into use is taken back at its end, so the next draft still names what is in use.
- **The children live on** over all rounds. They and the spare child call `forgetOpenTests()` when a round begins **and after every change of a test or of the words in use, before the notice is run again**, over their message channel, and confirm it; nothing waits for the 10 seconds or for any clock.
- **A kill needs no luck**: a child marked for it stops at a barrier after its n-th mail (a wrapper round the provider that tells the parent and waits), and the parent kills it there. A spare child, started beforehand, takes its place, so a start of 2 seconds is not waited for.
- Companies, members and notices are made with set-based inserts before the first round.
- The run writes its seconds by part (making, rounds, judging). If a reliable reading takes longer than a minute, it takes longer: neither cases nor kills are cut. Deadline 600 s.
- The four databases are dropped at the start and at the end, after a failure, on SIGINT and SIGTERM; no other database is touched.

## Planted faults

`--fault <name>|all`: `mark-lost`, `mark-added`, `link-changed`, `other-key`, `doubled`, `lost`, `mixed` (two wordings in one company), `words-of-other`. Each changes what the child sends or what the judge is given (another key for each try gives real doubles). **Each runs on 48 cases in which it can occur** (`mixed`: cases whose wording did not change), with 4 kills for `doubled` and `lost`, two faults a lane one after the other, so `all` is 384 cases with a deadline of 300 s; nothing is recorded. Exit 0 only when each was found in at least one case, and nothing else was.

## Readings

- Readings go to autobuild/kpi.json and docs/KPI_LOG.md with the step of `KTB_STEP`, only for a whole run without a fault.

## Done when

- `KTB_STEP=TAB6S07 node tools/kpi/experiments.mjs --only KTB13 --gate` exits 0 with 1,000 cases, at least 50 kills that count and 10 of them with a changed wording
- `node tools/kpi/experiments.mjs --only KTB13 --fault all` exits 0 in under 300 s
- `pnpm test tools/kpi/test/texts.test.ts tools/kpi/test/experiments.test.ts` passes: generator (same seed, same cases; every offence occurs), judge (each fault on a mail made by hand; a changed wording and an offence, right and wrong), arguments; no database
- after a run and after a run stopped with SIGTERM no database `erp_texts_kpi…` and no child is left
- `node autobuild/steps/tab6-checks.mjs phases` exits 0
- the report has `KTB13:` (value, seconds, kills, kills with a changed wording, refused), `Rule 14:` and, when a real fault of the product was found, `Found:` with the case; a fault is repaired in its cause, in this step, with a test beside it

## For the reviewer

Would a miss be blamed on the machine? Does the judge share code with what it judges? Which wrong mail would it miss? Do the kills hit the moment between two readers and between the send and `billing_notice_sent`? Is a mail lost by the measurement itself told apart from one lost by the product?

## Out of scope

- KB3, K1 (TAB6S08a); any change of the acceptance list.
