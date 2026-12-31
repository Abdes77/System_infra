STATUS: DONE

The test found no fault in the job: nothing under `packages/*/src` was changed, so there is no repair and no new fast test.

## Done when

- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`, twice in a row on the final file: exit 0 both times, `Tests 2 passed (2)`, 91 s and 90 s by the clock (74 to 75 s of it from the first worker to the count). Both printed

  `TAS5 KAS15: shares=200 addresses=500 kills=5 twice=0 lost=0`

  - The spec names the command without the variable. Run so it ends with exit 1, "no test files found": `*.slow.test.ts` is collected with `ERP_SLOW_TESTS=1` only.
  - The timeouts stand in the file: 90 s for the set-up, 180 s for the sending and 30 s for the count.
- `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts`: `Test Files 11 passed (11)`, `Tests 289 passed (289)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm verify`, the full run after the last change:

Verify: exit 0 in 2188 s

This was the second full run. The first, on the same code, ended with exit 1 after 2337 s: its only failure (1 of 72,820) was `tools/db/prune-test-tenants.test.ts` at its own 120 s, the case the brief names. As the brief says, that file was run alone more than 5 minutes later (41 of 41 passed), then everything again. Neither the file nor its limit was changed.

Kills: run 1 and run 2 of the final file, what the dead worker held at `sending`:

| Kill | Moment | Run 1 | Run 2 |
|---|---|---|---|
| 1 | over 40 mails, a mail taken, not answered | link: taken, not logged | copy: on its way; link: taken, not logged |
| 2 | over 130, a copy taken, not answered | link: on its way; copy: taken, not logged | link: on its way; copy: taken, not logged |
| 3 | over 220, an answer just out | copy: on its way; copy: taken, not logged | copy: taken, not logged |
| 4 | over 310, a call just come | link: on its way; link: not begun | link: on its way |
| 5 | over 400, a copy taken, not answered | copy: taken, not logged; copy: on its way | copy: taken, not logged; link: on its way |

"On its way" means the provider had the call and took the mail after the caller was dead. "Logged" means the row of the message log. No kill had to be repeated in these two runs.

Through 409: `other_payload` 5 recipients in run 1 and 4 in run 2; `in_flight` 0 calls in both. A lease outlasts every call, so no attempt can meet a running one.

Values: jobs expire after 10 s, first retry after 1 s, `leaseMs` 20,000, the provider takes a mail after 20 to 150 ms, seeds 20261224 and 20261225. The product's defaults (30 s, 60 s, 60,000 ms) are unchanged.

**The test can fail.** `send.ts` was broken twice for one run each and put back:

- without `keyTaken`: `twice=0 lost=4`, exit 1;
- with a key that changes at each attempt: `twice=9 lost=500`, exit 1 (500, because no log row had the expected key).

## What was built

- `packages/server/test/share/kill.slow.test.ts`: the provider's rules, the shares, the kills, the count (`countMails`) and the case that shows it can say `twice=1 lost=1`. It also asserts that no mail went to anybody else, every share is `done` without a code, a copy was hit, the 409 case was reached, and the workers' output holds no address.
- `packages/server/test/share/fixtures/share-worker.ts`: the worker process.

## Limits of the proof

- PDFs come from the fake renderer, which makes the same bytes of the same values. After each kill the test adds a deal to every workspace, so a copy made again differs as a real PDF would. Without that the 409 case would not come.
- The moments of the kills are fixed, but what the second job of the worker is doing then is not, so the hits differ from run to run.

## Deviations:

- `packages/server/test/share/send-support.ts` (not under "Owns") got a getter `url` on its stand-in `Provider`, which this test reuses: the worker process needs the address.
- The lease is 20 s, longer than the expiry of 10 s the brief sets as the least: a run may last 20 s, so a lease of 10 s would be shorter than a live run whose job expired.
- An address whose mail has no row in the message log counts as `lost`, and two rows of one key as `twice`.
- The lines are written with `process.stdout.write`: vitest hides the console of a passed test when an agent runs it.
- Besides the KAS15 line the test prints one line for each kill and one for the 409s.
- No K command was run: "Done when" names none and no product code changed.

The choices are in `docs/DECISIONS.md` under `## Final build, track TAS5`.

## Skipped:

- None. The provider is a server of the test, as the brief says; nothing was sent through Resend.

Plan changes needed:

- TAS5S12r: when `share-worker.ts` takes `cutForSender`, it must go on calling `defineScreensShareSend({ cut, leaseMs })` itself and not `registerServerJobs()` before it: a job that is defined already is left as it is, so the lease would silently be the product's 60 s. Links and copies of the test both hold a screen whose root is one `figure`; if `checkScreen` refuses that root, `queueShares` in `kill.slow.test.ts` needs another one, and that file is not under "Owns" of S12.
- TAS5S16r: a run of the kill test takes about 90 s, not 5 minutes.
- TAS5S10r, S11r, S13r, S14r and S17r: none found. Only their mentions of this test, its worker and `send-support.ts` were searched, as this step changed nothing else they use.

Rule 14: nothing generic was needed beyond a small seeded generator (mulberry32, as other suites of this repository have it), so no search was made; no package and no copied file was added.

Reuse: the pattern of `packages/jobs/test/worker.test.ts` and its `worker-child.ts`; `scratchQueue`; `Provider`, `sendWorkspace`, `versionOf`, `deal`, `mailEnv` and `closeSend` of `send-support.ts`; `newShare`, `newCopy` and `screenBlock` of `support.ts`; `createShare`, `shareMailKey`.

UI deferred: none.

No frozen file, migration or dependency was changed. PostgreSQL is left running for the gate, as it was found; no worker or other process of this step is running.
