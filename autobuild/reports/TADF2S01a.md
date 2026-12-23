STATUS: DONE

`packages/server/test/advertising/platforms/meta/cases/` holds `order.json` (134 cases), `order.ts` (types and reader) and `order.test.ts` (857 tests).

## Done when

- **`order.test.ts` reads every case and proves the list of the brief.** Ids are unique and equal to a list in the test; each row of the table of Q41.1545 and each case of the brief is there; a raising step is the last of its case, except in `set_end_day`; keys match the pattern with `<A>` as a UUID and are unique, except that a step with `waitMs` may stand again directly after itself. It also proves operation, `from`, `after` and `names` of every step, the times, that the end fits the last answer, that the amounts of the limit add up, and that the reader throws with the id of a broken case.
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/cases/order.test.ts`: `tadf2-checks tests: ok` (857 passed).
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S01a`: each `ok`. `fullrun TADF2S01a`: `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run after the full verify on the same files.
- The full `pnpm verify` ran once, in the background, to its end: `verify: ok in 1609.1 s`, `TADF2-EXIT 0` (`.tmp/tadf2-verify-TADF2S01a.log`). No code changed after it.

Verify: exit 0

Rule 14: nothing generic in this step. The reader uses `zod`, which `packages/server` already has.

Not confirmed: no page of Meta was read. Its research file (`docs/research/advertising-wire-meta.md`) says that no page names the code for a limit below what is spent; the code for an account on prepaid funds was not found there either. Both cases (`below_spent`, `prepaid`) use `100`, standing for the class `invalid`.

Provides: from `PT/cases/order.ts`: `interface OrderCase`, `interface OrderStep`, `FACTS` (the names a case may use in `facts`, each with its meaning), `readOrderCases(json: unknown): OrderCase[]`, `orderCases(): OrderCase[]`.

Not clear in the spec:

1. **`from`.** The table names `defaultStep` in some rows only. `core` is used for those rows and the lead form. `check_end_days` and `check_cap` are `binding`, because `checksBeforeStart` is the binding's member. `set_budget`, `set_end_day`, a pause, a removal and the start of an ad set or ad are `binding` by the letter of the table, although TADS's `defaultStep` could give the same steps.
2. **`spent_unknown` and `share_unknown`, "nothing sent".** Before any request, or after `cap_before:1`? After it: only that read says whether there is a limit, and so whether our own figures are needed. The brief of S04d takes the reading as input too.
3. **`dsa_name_missing`, `dsa_name_too_long`, "before anything is changed".** Managed: no request at all. Connected: after `dsa_read:1`, because the name matters only when both are missing. This follows the brief of S01c for a missing name; for one that is too long I used the same order.
4. **"Under 60 seconds old".** At exactly 60,000 ms the reading is too old, at 59,999 it is not; the same for the names and the limit.
5. **"From 3 hours after the upload".** At exactly 3 hours `running` ends the change. For a second upload the 3 hours count from that upload.
6. **15 minutes after `cap`.** At exactly 15 minutes there is no further wait. After `cap_again` they count from `cap_again`, and a limit still not visible then is `cap_unclear`. A limit with a wrong amount counts as not visible yet (brief of S01c).
7. **A first limit whose count started anew at once.** After `cap_again` it is looked at once more at 15 minutes as well ("the same after `cap_again`"). This holds only for a first limit with own figures above 0.
8. **`end_day_unknown` for a new ad set.** Clear when neither the mirror nor the change has a day. When the mirror has ad sets without an end day and the change names one, the spec can be read both ways; there is **no case** for it. S09b has to decide.
9. **`names` of `video_state`.** Q41.1552 lists it under "the object itself". The file says `video`, which names the id without doubt. `object` means what the step changes: the ad set in its key, or else the object of the change.
10. **`bid_no_way_back` when the present bid is unknown.** The spec does not say; the case refuses, as `autobuild/PLAN_NOTES.md` (point 10) and the brief of S09b do.
11. **The order of ad sets** in `set_end_day` and `set_bid`: that of `adGroupRows`. The spec names none.
12. **`code` for a refusal of Meta:** the code as the wire writes it (`100/3858079`, `3858634`, `200`).

For the later steps:

- The interface has no member for what a request asks for. For the limit and the names the following read shows it (`cap_after`, `dsa_check`). The end day of a new ad set (Q41.1546.5) and the categories (Q41.1554.1) stand only in `given` and `facts`, so S09b must compare the input itself.
- A fact that a case leaves out never stands in the way of the change (a place is found, a point of `live.json` is `open`); `FACTS` says so. `adGroupRows` holds only ad sets that are not removed now, as `ApplyFacts` does. `facts` on a step replaces whole members.
- In cases with long waits not every look is written; the sentence of the case says so, and `atMs` gives the time of each.
- Not in the file, because no change of the table shows it: points 6 to 8 of Q41.1548 (what the core counts, cancels and holds) and points 3, 4, 6 and 7 of Q41.1551 (TADM and the manager).

Deviations: none from the brief. `order.ts` exports `FACTS` and `readOrderCases` besides, so that broken cases can be tested. To settle keys and the order of steps I also read Q41.1103, Q41.1104 and Q41.1611, which `autobuild/SPEC.md` points to, on the branches of TADS and TADI. `docs/DECISIONS.md` has four new lines under `## Final build, track TADF2`.

Skipped: none.
