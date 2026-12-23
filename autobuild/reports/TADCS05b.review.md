# TADCS05b · review

## Problems found

1. **Medium, fixed. Google's 409 `ABORTED` ended a result for good.** The wire gives it class `conflict`, `not_applied`, and says in
   `WIRE_NOTES` of `sendResults` that it may be sent again (also in `docs/research/advertising-wire-google.md`). The table read it as
   a wrong request: halved at once down to a batch of one, then `refused` with alarm `our_mistake` when the target is there. No
   `sendResults` fixture shows it. Now `answers.ts` reads that one code as a platform that is down (default 31): `ready` after 1, 1,
   6, 12, then every 24 hours, not counted, `doubt` for a row in question. Every other `conflict` keeps its line. This departs from
   the letter of Q41.1716 for one code; DECISIONS line "TADCS05b review". Test: `Google 409 ABORTED may be sent again`, with the
   wire's fixture `errors/error-409-without-failure.json`.
2. **Low, fixed. "Too new" was not proven with the recorded answers.** The expected state `ready` is the same when our table does not
   know the code (class `rate` then gives 6 hours too, but notes a rate for the whole account). A test now asks 6 hours, not counted
   and `noteRateMs` null of `error-too-new` and `error-too-new-event`, and 60,000 of `error-rate-minute`.
3. **Low, fixed. `error-destination-and-event`**: the test now also shows the halving (`batchSize` 1, at once, not counted).
4. **Low, fixed.** The builder's DECISIONS line said that no line of the table changed; that half sentence is reworded. The builder's
   report still says `answers.ts` is unchanged: that was true before this review.

Not changed: the DECISIONS lines of this step stand at the end of the file, as "Owns" asks, and so below the heading of track TADG.
The generated table test, not changed here, took 4.7 s, close to the track's 5 s for one test.

## Checked by hand, against Q41.1716 and Q41.1717

"In question" is a row with `maybe_taken` from before.

| Fixture | Row | Never in question | In question |
| --- | --- | --- | --- |
| `answer-terms` | 1, hashes, `permission` | `waiting` `account` | `waiting` `account`, doubt kept |
| | 2, click id, `not_processed` | `ready` at once, not counted | `doubt` at once |
| `answer-error-without-index` | 1 and 3 with `msclkid`, 5615 `unknown` | `doubt`, 2 hours, not counted | the same |
| | 1 and 3 with hashes only | `unsure` `unknown_answer` | the same |
| | 2, refused by the wire | `refused` `no_consent` | `unsure` `no_consent` |
| `error-fault-for-all` | 1 and 3, 109 `auth`, `not_applied`, click id or hashes | `waiting` `account` | `waiting` `account`, doubt kept |
| | 2, refused by the wire | `refused` `no_consent` | `unsure` `no_consent` |

All agree with the code and the tests. I also compared the expected state of all 43 fixtures with the recorded answers, and the codes
with which the wires refuse a result (7 and 8) with `src/results.ts`: none is missing.

## Commands, after the changes

- `node autobuild/steps/tadc-checks.mjs tests packages/server/test/advertising/results/` -> 18 files, 629 tests passed
  (`answers.test.ts` 131), `tadc-checks tests: ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> each `verify: ok`, exit 0
- `node autobuild/steps/tadc-checks.mjs scope TADCS05b` -> ok
- `node autobuild/steps/tadc-checks.mjs needs tadg tadb` -> red only with "is not in origin/main" for both packages, as the brief says
- the full `pnpm verify` was not run: the track session makes it

No frozen contract file, attack case or oracle file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

Changed after the full run: `packages/server/src/advertising/results/answers.ts`,
`packages/server/test/advertising/results/answers.test.ts`, `docs/DECISIONS.md`
