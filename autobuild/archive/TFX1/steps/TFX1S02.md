# TFX1S02 · ping.test.ts: the timeout race removed

## Outcome

`packages/db/test/ping.test.ts` passes every time because the race it had is gone (QFX1.1): the
failure was made to show on the old code, the cause is named, and the file passes 20 runs in a
row while the server and database suites run beside it.

What is known: "timeout race", seen at T14R closing; no output was kept. The case "rejects when
the database is slower than the limit, and the pool answers the next ping" holds a TCP relay's
answers, expects `pingDb('client', env, 300)` to reject within 2 s, releases the relay and
expects the next ping within 1 s.

**Leads to confirm, not to assume.** `pingDb` (`packages/db/src/platform-api.ts`) cancels the
query on its timer; the cancel request opens a connection through the same relay, whose answers
are held; the pooled connection stays busy until Postgres answers the cancelled query, so the
next ping may queue behind it, or the cancel may arrive after the answer it was meant to stop.

**How.**

- **TK4 first.** Track TK4 may change the db package (its QK4.5 names this test). Run
  `git fetch origin main` (read only), then
  `git log --oneline HEAD..origin/main -- packages/db/test/ping.test.ts packages/db/src/platform-api.ts`.
  If `main` already changed these files, read that change, build on the same approach where it is
  sound, and say in the report what `main` did. Do not merge `main` (the track session does).
- **Reproduce on the old code**, under load:
  `node autobuild/steps/tfx1-proof.mjs proof ping-old --load --exclude ping.test.ts -- pnpm test packages/db/test/ping.test.ts`
  (add `--runs 50` if 20 do not show it). Record the command, runs, failures and the message.
- **Repair the cause**, in the test (wait for the event: the cancel answered, the held answers
  flushed, the connection idle; await the promise or handle of that event) or in `pingDb` (a
  cancelled ping leaves the pool in a known state), with a test for a code change. The bounds stay
  exactly as they are: `did not answer within 300 ms`, `toBeLessThan(2000)`, `toBeLessThan(1000)`.
- Not allowed (the gate's guard refuses them in added lines): a longer limit, `setTimeout` or a
  sleep in the test, `retry`, `skip`, `todo`, a `timeout:` option, a numeric limit argument, a
  vitest setting; in `src`, a sleep, a delay or a retry.
- Rule 14 of `autobuild/RULES.md`: no generic code is expected; add no dependency.

## Read

- `packages/db/test/ping.test.ts`; `packages/db/src/platform-api.ts` lines 50 to 100 (`poolOf`, `pingDb`)
- `autobuild/steps/tfx1-proof.mjs` lines 1 to 22 (how the proofs and guards work)

## Owns

- `packages/db/test/ping.test.ts`, a new `packages/db/test/ping-*.test.ts` if needed,
  `packages/db/src/platform-api.ts` (`pingDb` and `poolOf` only)
- `docs/DECISIONS.md`: lines `- TFX1S02: …` at the very end, only for a choice you made

## Do not change

- Config and environment files, `tools/**`, `autobuild/steps/tfx1-proof.mjs`; frozen contract
  files; migrations; the other flaky tests of this track; the documents.

## Interfaces

- Consumes and keeps: `pingDb(role, env?, limitMs?)` and its 5 s default.
- Provides: for TFX1S08, in your report, one sentence on the cause and the repair.

## Done when

- `pnpm verify` exits 0.
- The failure was made to show on the old code (command, runs, failures, message in the report).
- `node autobuild/steps/tfx1-proof.mjs proof ping --load --exclude ping.test.ts -- pnpm test packages/db/test/ping.test.ts`
  prints `20 runs in a row passed under load`.
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S02 && node autobuild/steps/tfx1-proof.mjs loosen TFX1S02 && node autobuild/steps/tfx1-proof.mjs kept TFX1S02` exits 0.
- The report has: what `main` did to these files (or "nothing"), the reproduction, the cause,
  the change, product bug yes or no, the proof's summary line.

## For the reviewer

Put the old version back (`git show HEAD^:<file> > <file>` for each changed file), run the
reproduction and confirm it fails as the report says; restore (`git show HEAD:<file> > <file>`);
run the 20-run proof above once more.

## Out of scope

- `units.test.ts` (TFX1S03) and the other tests of this track.
