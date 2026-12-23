# TADCS05a · Review

Two problems in the code and one misleading test title, all mended. No row in question can be sent where it may not be, or be
freed by an answer that does not settle it.

## Found and changed

1. **An attack case was not met, and the report did not say so** (medium). `twice-65` (frozen) expects that rows whose entries all
   say "another one was wrong", with none named, are "not at the same time due now and not counted". The code gave exactly that
   (`readyAt` now, `counted: false`), and the test checked `batchSize` 1 instead, with a comment on why that was enough.
   Default 20 says the same as the case: these codes are free of an attempt only beside a named entry. Now such a halving counts
   an attempt; every other halving stays uncounted. The test asserts the case's own words. 200 rows still come down to 1 on the
   eighth send, but a row that already had counted attempts can end `gave_up` (alarm) before it stands alone. By their code the
   wires of LinkedIn and Google never give this answer: they always name an entry.
2. **A row could wait for years** (medium). `retryAfterMs` of a class `rate` or `quota` was taken as it came. The wires of Google
   and LinkedIn pass on up to 999,999,999 seconds (31 years): the row would stay `ready` with that `readyAt`, and `too_old` is only
   asked at a look, so it was lost without a trace. A number no date can hold made `readAnswer` throw. The wait is now one minute
   to one day, for the row and for `noteRateMs`; one day is also the most that the unmerged pacing of TADH takes from a platform.
   The same bound holds for `not_sent`. New test: "a wait of years, or one no date can hold: a day at most".
3. **A test title said 8 and asserted 7** (low). It now counts sends, the one of 200 included: 8, as in Q41.1716.

## The two deviations of the builder

- A row in question whose target is gone is `unsure`, not `doubt`: right. The brief and the table both say "the others `unsure`",
  and the platform knows the key in the old target only.
- Halving rounded down, "7 rounds, not 8": right, and no real deviation. 200, 100, 50, 25, 12, 6, 3, 1 are 8 sends.

Not listed by the builder, and accepted: `build_threw` in a batch of one is `refused` with `our_mistake` without `askTarget`. The
brief's sentence on halving can be read otherwise; the table of Q41.1716 is plain, and nothing reached the platform.

## Checked without a finding

- Sending twice: `takenCleared` only with a certain answer and `maybeTakenBefore` null; every `unknown` without a second send is
  `unsure`, also for `auth`, `rate` and 5615; wrong number of entries, foreign or double key is `doubt` for all.
- One refusal in the name of all, and mixed errors: read against the code of all five wires (Google and Microsoft on their
  unmerged branches). `REFUSED_BY_THE_WIRE` holds every code with which the five `sendResults` refuse an entry, all of them class
  `invalid` and `not_applied`. Microsoft's own entry errors beside one error for all the others stay each with its entry.
- Rows that no branch answers: every class, both outcomes and unknown `not_sent` reasons end in a state.
- Leaks: the kept error is class, code and field; no message. Nothing is copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- The expectations of the other attack cases compared with the assertions, the fixture states with the fixtures' wires.

For the steps that store it (TADCS12a, 12b), no change here: `looks` is one number for all kinds of waits, so a row that waited for
its target many times begins its next kind of wait at the longest step (at most 24 hours).

## Commands

- `tadc-checks.mjs free`, `tests …/answers.test.ts` (81 passed), `attacks TADCS05a`, `scope TADCS05a`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. The full `pnpm verify` was not run (section 1).
- No frozen contract file and no frozen test of the track was changed.

Changed after the full run: packages/server/src/advertising/results/answers.ts, packages/server/test/advertising/results/answers.test.ts

Lines for docs/DECISIONS.md:
- TADCS05a: a halving because every open entry is `not_processed`/`batch_rejected` and none is named counts an attempt (default 20, attack case twice-65); every other halving does not.
- TADCS05a: a wait named by a platform or by our pacing counts from one minute to one day, for the row and for `noteRateMs`, so that a header cannot park a result for years.
