STATUS: DONE

# TADCS05a · Reading an answer

`packages/server/src/advertising/results/answers.ts` (467 lines, pure) with
`answers.test.ts` (80 tests: the table lines, the generated table, the 16 wire fixtures, the 41 attack cases of this step) and
`answers-expected.json`.

## Done when

- One test per line of the table of Q41.1716, never in question and in question: `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/answers.test.ts` -> `Tests 80 passed (80)`, `tadc-checks tests: ok`.
- Every `answer*` and `error*` fixture of the three wires has an entry, and a missing or extra one fails (`has an entry for every
  fixture and no other`): same run.
- Generated table (every class, both outcomes, ten codes, lost, build_threw, not_sent; batches of 1, 2 and 200; all five
  platforms; in question or not; repeat allowed or not; targetThere unset, true, false), 40 `not_applied` answers that never
  refuse, and default 31 to its end: same run.
- `node autobuild/steps/tadc-checks.mjs free` -> `tadc-checks free: ok`.
- `node autobuild/steps/tadc-checks.mjs attacks TADCS05a` -> `80 passed`, `tadc-checks attacks: ok`.
- `node autobuild/steps/tadc-checks.mjs scope TADCS05a` -> `tadc-checks scope: ok`.
- `node tools/verify.mjs --only typecheck` -> `verify: ok`, exit 0; `--only lint` -> exit 0 (no diagnostic in this step's files,
  `biome check` on them is clean); `--only check` -> `check ok: ...`, `verify: ok`, exit 0.

Rule 14: nothing searched outside the repository: the module is the track's own decision table (platform-specific, no library has
it). Used what is there: `doubtUntil` and `nextLook` of `rules.ts`, the types of `wire-shape.ts`, the attack-case reader. The wire
codes were read from the wires (main: Meta, LinkedIn; unmerged branches, names only: Google, Microsoft, TikTok). Nothing copied.

Provides: in `advertising/results/answers.ts`, the signatures of section 5 unchanged:
`type SendOutcome`; `interface SentRow`, `RowAnswer`, `BatchAnswer`;
`readAnswer(input: { platform: ResultPlatform; rows: readonly SentRow[]; outcome: SendOutcome; now: string; targetThere?: boolean }): BatchAnswer`.
For the steps that store it (TADCS12a, 12b, 16a):
- `looks` and `batchSize` are the row's new values; `batchSize` is null once a row is ended, kept on other open rows unless halved.
- `takenCleared` true means `maybe_taken` may be set to null; it is false for `sent`.
- reasons: `too_old`, `in_future`, `no_id`, `account_moved`, `target_gone`, `account`, `billing`, `gave_up`, `build_threw`, or the
  platform's code for a refusal; an `unsure` row also has `lost_answer`, `unknown_answer` or `attempts` (the oracle's causes).
  `ready` and `doubt` have null, except `target_gone`.
- alarms: `our_mistake`, `gave_up`, `account_moved`, `billing`, each once per batch.
- With `askTarget: true` the rows are a safe provisional answer (`ready` after an hour, `doubt` in question, or `unsure` where no
  second send is allowed); call again with `targetThere`.

Lines of the table:
| Line of Q41.1716 | Test in `answers.test.ts` |
| --- | --- |
| ok, no error | ok, an entry without error: sent |
| ok, not_processed or batch_rejected | ok, an entry not_processed or batch_rejected: ready at once, not counted |
| entry invalid, policy, notFound | an entry invalid, policy or notFound with not_applied: refused with the code |
| too_old, in_future, no_match_key | an entry too_old, in_future or no_match_key: skipped |
| Microsoft 5615, Google too new | Microsoft 5615 and Google too new: ready after 2 and 6 hours, not counted |
| one entry permission | one entry with class permission, the others not_processed: that row waits |
| request invalid, policy, conflict | an error of the request invalid, policy or conflict: halved; a batch of 200 is halved down to 1 in 8 rounds (measured: 7) |
| the same, batch of one | the same in a batch of one: the target is looked for, then refused with our_mistake |
| notFound, 5314, 5606, LinkedIn 400 | notFound, 5314, 5606, LinkedIn 400 alone: is the target gone? |
| transient, billing not_applied | transient or billing with not_applied: waits that do not count; billing alarms |
| rate, quota, paced | a class rate or quota, or not_sent paced: after the wait, at least a minute |
| auth, permission, sign_in_again | a class auth or permission, or not_sent sign_in_again: waiting for the account |
| platform_stopped, feature_off, not_available | not_sent platform_stopped, feature_off, not_available: ready after 1 hour |
| no_account, wrong_account | not_sent no_account, wrong_account: skipped account_moved, alarm |
| lost, unknown, count_mismatch, stale sending | lost, an unknown outcome, count_mismatch, the sweep of sending: doubt, later each time |
| build throws | build throws: halved; in a batch of one refused with our_mistake |
| 8 attempts; matching by key | at 8 counted attempts ...; an answer that is not one for this batch is doubt for all of it |

Deviations:
- A row in question whose target is gone is `unsure`, not `doubt`, although the general rule turns `ready` into `doubt`: the
  table's own line says "the others `unsure`" (attack lying-platform-16).
- 200 rows halve to 1 in 7 rounds (floor), not the 8 the requirement's example names; still well inside 40 hours.

Skipped: none. The full `pnpm verify` is left to the track session (section 1); no line `Verify:` here.

Lines for docs/DECISIONS.md:
- TADCS05a: a class `unknown` with `not_applied` (no line of the table) is read as `transient`: it waits without counting and ends by `too_old`, so that no row is refused for a cause nobody knows.
- TADCS05a: `not_sent` `paced` (and `rate`, `quota`) gives `noteRateMs` null: it is our own pacing, there is nothing new to note; an unknown `not_sent` reason is `ready` after 1 hour.
- TADCS05a: "half of the number sent" is rounded down and counts only the rows really sent, not those the wire refused itself.
- TADCS05a: entries all `not_processed`/`batch_rejected` with no other one named are read as class `invalid` of the request (the kept error keeps the wire's class), so a send of them always ends.
- TADCS05a: `auth` and `permission` answers of a platform count an attempt (they are not in the list of those that do not) and raise `looks` for the account's waits.
- TADCS05a: the wire's own refusals are not counted; per wire they are the codes of `REFUSED_BY_THE_WIRE` in `answers.ts`, and only with class `invalid` and `not_applied` (TADCS05b checks Google's and Microsoft's).
- TADCS05a: an `unsure` row keeps the table's reason; where only the doubt ends it, the reason is `lost_answer`, `unknown_answer` or `attempts`, the oracle's causes.

Verify: exit 0 in 1229 s (1617 test files, 62972 tests; joined run of TADCS02a, TADCS02b, TADCS03, TADCS04, TADCS05a, TADCS06, TADCS09b, TADCS10a)
