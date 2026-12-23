STATUS: DONE

Step TADIS11a: pure functions for when a read is due, from which instant it asks, what each answer does, and how a read goes round an unreadable lead.

Verify: exit 0 (joined run of 05a, 06a, 07a, 10a, 05b, 10b, 11a, 12a)

## Done when
- `due.test.ts`, `read-rules.test.ts`, `narrow.test.ts`: `pnpm test packages/server/test/advertising/leads/due.test.ts packages/server/test/advertising/leads/read-rules.test.ts packages/server/test/advertising/leads/narrow.test.ts packages/server/test/advertising/leads/rules.test.ts` -> `Test Files 4 passed (4)`, `Tests 91 passed (91)`.
  - due: each interval and bell line on both sides; 1,000 keys spread over the 10 %, every tenth filled, none late.
  - read-rules: every row of the table on all four platforms; outages of 1 hour, 3 days, 70 days at Google and 100 at Meta; days of 23 and 25 hours (Europe/Stockholm).
  - narrow: 500 seeded lists with one to three bad leads for each simulated platform (end counted in or out, seconds, days in three zones): every readable lead outside the skipped places is read, a LinkedIn place is at most 1 minute, at most 40 requests per place, and the JSON round trip of the state changes no request.
- `node autobuild/steps/tadi-checks.mjs free` -> `tadi-checks free: ok`; `scope TADIS11a` -> `tadi-checks scope: ok`.
- `node tools/verify.mjs --only typecheck` -> `verify: ok`; `--only lint` -> `verify: ok` (warnings and infos only); `--only check` -> `verify: ok`.
- Full verify: not run here (worktree below `/home/user/wt/`); the track session runs it for the batch.

Rule 14: no library searched or added. The three files are this product's own rules (intervals, the table of answers, halving around a refused range); `node:crypto` gives the hash of the key.

Provides:
- `due.ts`: `nextReadAt(input: NextRead): string` with `NextRead { rule, bindingMinutes: number|null, campaignActiveAt: string|null, bells: ReadBells|null, expected: readonly string[] /* bell instants of expected leads not yet found */, key, now }` and `ReadBells { subscribed, missedBellAt, belledAt, readBegan }`; `missedBell({ at, readBegan, bellAt }): boolean`.
- `read-rules.ts`: `readFrom({ heldFrom, lastCompleteAt, deepAt, rule, now }): { from, deep, maybeLost: {from,to}|null }`; `ANSWERS`; `answerOf(came: ReadCame, { rule, failures, retryAfterMs }): { cursor: 'keep'|'drop'|null, counted, failures, waitMs: number|null /* null: the read ends */, alarm: 'leads_no_access'|'leads_behind'|null }`; types `ReadCame`, `ReadErrorClass`, `ReadAlarm`, `AnswerName`, `AnswerRow`, `ReadEffect`, `ReadStart`, `ReadFrom`.
- `narrow.ts`: `startNarrow({ fromIs, from, to }): NarrowStep`; `narrow(state: NarrowState, outcome: 'ok'|'failed'): NarrowStep`, `NarrowStep = { kind:'ask', state, from, to: string|null } | { kind:'end', skipped: {from,to}|null, goOnAt, done } | { kind:'wait' }`; `addSkipped(skipped, {from,to}): { skipped, maybeLost }`; `cutAtSkipped(range, skipped, fromIs): { ranges, skipped }`; `retrySkipped({ skipped, triedAt, rule, now }): { skipped, maybeLost, retry: {from,to,place}[], triedAt }`; `MAX_SKIPPED`, `Skipped { from, to, tries }`.

For TADIS11b:
- Call `startNarrow` after the third `unknown` failure on a page, save `step.state`, and report each asked range as `ok` only after its last page. On `end`: note `skipped` with `addSkipped`, continue at `goOnAt` unless `done`. On `wait`: drop the state and back off.
- `cutAtSkipped` and `retrySkipped` return the places to store; a retried place that is read through is removed by the caller. `triedAt` needs a place to be kept (the daily read's `deep_at` can serve).
- `nextReadAt` needs `readBegan`, the last bell and the expected bell instants from the rows.

Deviations:
- `narrow` is started by `startNarrow`; the end step also carries `done`, may carry `skipped: null` (the range answered after all), and there is a third answer `wait` (TikTok, or even the end of the read fails).
- `cutAtSkipped` takes `fromIs` and also returns the places, widened for a platform with only a beginning.
- `retrySkipped` takes `triedAt`, because a place `{ from, to, tries }` does not say when it was tried.
- Under a platform that fails every request and takes an end (LinkedIn), each narrowing skips one minute and the places grow into one; nothing is lost while the platform keeps the leads, but it costs about 17 requests a minute of range. TADIS11b may want to bound that.
- The wire contract's `listLeads` (autobuild/specs/part-41/wire.ts.txt) has `from` only; Q41.1624 halves LinkedIn's end with `to_at`. Whoever asks the platform (TADIS11b) needs the end to be askable or filtered.
- Files outside "Owns": none (`docs/DECISIONS.md` is owned: five lines at its end).
