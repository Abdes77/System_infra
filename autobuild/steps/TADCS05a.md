# TADCS05a · Reading an answer

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2). It may be built
  beside one of TADCS06, 09b, 10a, after TADCS04; they own no file in common but `docs/DECISIONS.md` (from a worktree your lines
  stand in the report).
- Requirements: Q41.1716. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1716`

## Outcome

Every answer to a send has exactly one meaning for each row of the batch, and no answer can clear a doubt it did not settle.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 4.10 4.11 4.17 4.18 4.20 4.31
  5.wire-shape 5.value 5.answers` (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the
  points of its section 4)
- with `req`: Q41.1716, Q41.1713 (the paragraph on `maybe_taken`), Q41.1717
- autobuild/SPEC.md "What the five wires do with results" (the table and the paragraph below it)
- `packages/ads-wire-{meta,linkedin,tiktok}/test/fixtures/sendResults/{answer,error}*.json` (`value`, `error` or `expected` is
  what the wire answers)
- for names only: `git show origin/claude/final-build-tadg:packages/ads-wire-google/src/results.ts` lines 40 to 60 and 205 to
  230, `git show origin/claude/final-build-tadb:packages/ads-wire-microsoft/src/errors.ts` lines 25 to 65

## Owns

- `packages/server/src/advertising/results/answers.ts`
- `packages/server/test/advertising/results/answers.test.ts`
- `packages/server/test/advertising/results/answers-expected.json`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- The signatures of section 5. `rows` are the rows that were sent, in order; `repeatAllowed` is what `mayRepeat` says now; the
  caller stores the answer. The table is data where it can be: classes, and codes per platform. Waits come from `rules.ts`
  (`doubtUntil(attempt)`, `nextLook('transient' | 'billing', looks)`): `attempt` is the number of counted claims with this one,
  not of doubts.
- **In this order.** (1) Entries are matched by `key`; another number of entries, a key that is not ours or stands twice:
  `doubt` for the batch. (2) Entries the wire itself refused before sending (known by their codes: `too_old`, `in_future`,
  `no_match_key`, `no_identifier`, `not_supported`, `no_consent` and the rest, listed per wire) are set aside; when the others
  are two or more and all carry the same class and code, it is an error of the request. A batch of one is an entry. (3) The
  outcome: only `not_applied`, `not_sent` and `build_threw` can clear the doubt, **and only for a row whose `maybeTakenBefore`
  is null**. (4) The class, by the table of Q41.1716.
- **A row that stays in question** is `doubt` wherever the table says `ready`, and `unsure` wherever it says `refused` or
  `skipped`.
- Not counted (`counted: false`): `not_sent`, `paced`, `rate`, `quota`, a switch, `not_processed` and `batch_rejected` beside a
  named entry, a halving, **and a platform that is down, but only with `not_applied`** (default 31): class `billing` is
  `waiting`, `billing`; `transient` is `ready` after `nextLook('transient', looks)`; both raise `looks` and end only by
  `too_old`. With `unknown`, which is what all wires give for `transient`, the row is in question: `doubt` and counted where
  `repeatAllowed`, else `unsure` at once. At 8 counted attempts `refused`, `gave_up`, alarm; in question `unsure`.
- **Halving** (class `invalid`, `policy`, `conflict` of a request, or `build_threw`): `batchSize` is half of the number sent, at
  least 1, due at once, for rows with `not_applied` or `repeatAllowed`; the others `unsure`. In a batch of one: `not_applied`:
  first `askTarget`, and with `targetThere: true` `refused` with alarm `our_mistake`; `unknown`: `doubt`, and `unsure` when no
  further send is allowed.
- `askTarget` also for `notFound` on the request or on every entry, Microsoft `5314` and `5606`, LinkedIn's `400` in a batch of
  one. Called again with `targetThere: false`: reason `target_gone`, rows not in question `ready`, the others `unsure`.
- Too new: Microsoft `5615` 2 hours, Google's `CONVERSION_ACTION_TOO_RECENTLY_CREATED` (class `rate`) 6 hours, not counted,
  **`noteRateMs` null**. Every other `rate` or `quota`: at least one minute, `noteRateMs` as named.
- The lines on Google and Microsoft are written now from the spec and tested with made-up answers; TADCS05b tests them against
  the fixtures of those wires. The error kept in the row is class, code and field; **never the message**.

## Done when

- `answers.test.ts`: one test per line of the table of Q41.1716, named after it, for a row that was never in question and for
  one that was
- `answers-expected.json` names every `answer*` and `error*` fixture of the three wires with the expected state per entry; a
  fixture without an entry fails the test
- a generated table (every class, outcome, batch of 1, 2 and 200, in question or not, repeat allowed or not): no row in question
  ever ends `ready`, `refused` or `skipped`, and no `unknown` clears a doubt; 40 answers `transient` or `billing` with
  `not_applied` in a row never refuse a row; the table of default 31 for `transient` and `billing` with `unknown`, per platform,
  to its end
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/answers.test.ts`, `node autobuild/steps/tadc-checks.mjs attacks TADCS05a`, `node
  autobuild/steps/tadc-checks.mjs scope TADCS05a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, `Lines of the table:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session
  (section 1), never by you**

## Out of scope

- The fixtures of Google and Microsoft (TADCS05b); storing, alarms and the list of targets (TADCS12b).

## Review

By an agent that did not see the work, on Opus at high effort. Look for the line that sends twice: an `unknown` read as certain,
one refusal in the name of all, two different errors in a batch that both mean the request. Then for a line that loses: a row
that no branch answers. Do not run the full `pnpm verify` (section 1).
