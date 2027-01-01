# TAS5S09r · KAS15: 200 shares, 500 addresses, the worker killed five times

## Outcome

The parts built so far run together with real worker processes: 200 shares with 500 addresses are queued, the worker is
killed with SIGKILL five times in the middle of sending, and every address has exactly one mail. The number is printed. Faults this finds
in the job are repaired here, each with a fast test beside it.

## Read

- `packages/server/src/share/send.ts`, `store.ts`, `packages/server/src/jobs/screens-share-expire.ts` and their tests (TAS5S04, S07, S08); the section "Deviations" of `autobuild/reports/TAS5S01.md` to `TAS5S08r.md`
- `packages/jobs/test/fixtures/worker-child.ts` (whole), `packages/jobs/test/worker.test.ts` (how a child is started, killed and waited for), `packages/db/src/testing.ts` lines 599 to 686 (`scratchQueue` and its options)
- `tools/kpi/jobs.mjs` lines 1 to 30 (when a kill counts), `packages/server/src/adapters/email-provider.ts` lines 200 to 330 (the Resend driver reads `globalThis.fetch` at each call), `packages/server/test/email/resend-stub.ts` (a local server in its place)
- `docs/HOWTO.md` lines 1056 to 1066 (tests that run beside the suite), `vitest.config.ts` lines 40 to 46 (`*.slow.test.ts` needs `ERP_SLOW_TESTS=1`)

## Owns

- `packages/server/test/share/kill.slow.test.ts`, `packages/server/test/share/fixtures/share-worker.ts` (new)
- repairs in `packages/server/src/share/**` and `packages/server/src/jobs/screens-share-expire.ts`, with their fast tests

## Do not change

- `vitest.config.ts`, `package.json`, `packages/jobs/**`, `packages/db/src/**`; no switch for a test in product code; no new acceptance suite (`tools/accept/**`): the time budget of `accept:run` is full (16,195 of 16,200 s) and not touched, this suite runs as a check of its own steps.

## Interfaces

- **The provider is the real driver against a small server.** The stand-in provider takes any payload for a known key, so it would hide the very case this test is for. The parent runs a `node:http` server that keeps for each `Idempotency-Key` the payload: a new key is accepted after a seeded 20 to 150 ms and gets an id; the same payload again gets the first id; another payload gets 409 with `name` `invalid_idempotent_request`; a call while the first is under way gets 409 with `concurrent_idempotent_requests`. A call it began to accept counts as accepted also when the caller died. It keeps the accepted messages by address.
- The child: `node --import tsx .../share-worker.ts <json>` (so SIGKILL reaches the worker and no wrapper), as `worker-child.ts`: transaction limit, `defineScreensShareSend({ cut, leaseMs })` with a `cut` of the fixture that hands the stored tree on with its type as `typeIds`, `startWorker` on the scratch queue; with `tenantIds` it must name all 4 tenants, for it then serves and expires jobs of those only. It sets a test value for `RESEND_API_KEY` and replaces **its own** `globalThis.fetch` by one that sends calls for `https://api.resend.com` to the parent's server and refuses every other host. So the product gets no variable for the provider's address, which production could misuse. `FAKE_PDF_DIR` is a fresh folder.
- 200 shares through `createShare` in 4 tenants of 5 owners each (at most 50 a day a person), 130 links and 70 copies, with 1 to 5 addresses, 500 in all, a third of them members. Fixed seeds. Copies need `records.csv` on and a screen of one figure.
- Five kills at different moments: the parent waits until the number of accepted messages passes a mark (for example 40, 130, 220, 310, 400), kills at once, waits for the exit and starts a new child. A kill counts only when at least one recipient stood at `sending` at that moment (read from the table right after); one that does not count is done again, at most ten in all. At least one of the five must hit a copy at `sending`.
- The scratch queue gets short retry delays and a short expiry (`ScratchQueueOptions`), and `leaseMs` is shortened **in the fixture**, never below the longest a dead run can still act (its expiry); the product's defaults stay. Aim at 5 minutes a run or less. Write the values into the report.
- Counted from outside: accepted messages for each address at the server, rows of `tenant.email_messages` for each key, states of the recipients. `twice`: addresses with more than one; `lost`: addresses with none, or a recipient not `sent`. The report also says **how many recipients ended through 409 `other_payload`** and how many calls got `in_flight`; none of the first over two runs means the test does not reach the case: change the marks. Prints exactly

`TAS5 KAS15: shares=200 addresses=500 kills=5 twice=0 lost=0`

  with the counted numbers and fails unless the last two are 0 and the first three as stated.
- The count is one function over what lies outside (the server's messages, the log rows, the recipients). A second case shows that it can fail: given the messages of a run with one doubled and one taken out, it says `twice=1 lost=1`.

## Done when

- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts` passes twice in a row and prints the line: `describe('KAS15')`, at least 2 tests. (The spec names the command without the variable; then no test is collected. Say it in the report.) At most 5 minutes a run on this machine; the timeouts of these tests are written in the file.
- `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts` passes.
- The report has `Plan changes needed:` with the briefs TAS5S10r to S17 that no longer match the code, or "none", a line `Kills:` with the state each one hit, and a line `Through 409:` with the two numbers.
- `pnpm verify` exits 0 (last section).

## Out of scope

- The registered job with the real cut: TAS5S12r runs this file again with it.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). The kill harness of `@erp/jobs` is the pattern; no package is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file, no migration, no new dependency.
- **Track TAS10 (the shape of a screen, checking and cutting it) is not on this branch**: `packages/server/src/assistant/`, `packages/api-contract/src/schemas/screen.ts` and the feature `assistant.screens` do not exist here; do not import, imitate or create them. A screen is a JSON value `{ format: 1, title, root }` whose `root` is a `BlockNode` of `@erp/config`.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S09r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes 35 to 45 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone more than 5 minutes after the last run (it clears what earlier runs left), then all of it again; neither file nor limit changes. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
