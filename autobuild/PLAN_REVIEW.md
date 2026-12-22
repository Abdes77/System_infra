# Plan review of track TADW

Three critics read the plan (completeness and architecture; step design; model, effort and cost). No agent ran on Fable
(`autobuild/CHAIN_C.md` difference 4). Their findings, as the coordinator passed them on, and what was done. Each was
checked against the code first.

## Gates and flow

1. **TADWS13's gate would time out.** Applied. `skip_verify`, the three `--only` phases, proof of the builder's full
   `pnpm verify`; the TADWS13a path is gone. The step records it in docs/DECISIONS.md under differences 5 and 8. The full run
   is repeated at closing.
2. **Dropped reviews pass silently.** Applied. TADWS13's first check fails while a step of `autobuild/state.json` has
   `review: "dropped"` without a finished step `<id>-review`; heading `Not reviewed:`; the remedy (a replan with an opus/high
   review step) is in the brief. The state keeps "dropped" for good, hence the second half of the condition. A dropped review
   of TADWS14 itself comes after this check: `ab.mjs finish` prints it under `not_reviewed`.
3. **Figures on the console are hidden from agents.** Confirmed (vitest's `minimal` reporter when `AI_AGENT` is set).
   Applied: the test writes `.tmp/ads-text-examples.json`; the gate deletes it, runs the tests and reads it.
4. **Stale verify proof.** Applied in another form: a hash of content in place of file times. `ab.mjs` restores files with
   `git stash` when it drops a review, which gives them new times and would have failed a sound third review. The proof is
   stored as `.tmp/tadw-proof/<git tree hash>.json` over every file outside `docs/` and `autobuild/`; the gate computes the hash
   again. Tried: missing, right, after a change, after undoing it, with a failed test.
5. **Reviewer's full run.** Applied in the gate note of every build step; documents are outside the hash.
6. **`tools/checks/pins.mjs`.** Applied: TADWS01's Owns and Read, spec table.
7. **Test plans take every key.** Confirmed in both files. Applied: TADWS08's Owns, Read and a check; spec table. The exact list
   in `packages/api-contract/test/contract.test.ts` was in the brief already and is now in the spec table too.
8. **The cases met too late.** Applied: TADWS10a (runner and judge, tested with fake writers) and TADWS10b (`writeAdTexts` and
   the test over all cases). TADWS11 keeps `eval.ts`, the branch in `cli.ts` and the KPI tool, and may repair what it finds. No
   brief names BLOCKED as an outcome.
9. **"KAD9b missed" path.** Applied in TADWS12 and TADWS13. The floor is one constant, `FIRST_TRY_FLOOR`.
10. **Hosts are reachable.** Applied in TADWS05, 06 and 07.

## Content

11. **Political.** Applied in TADWS04 and TADWS06: word rules, and category-only examples judged on the whole text.
12. **Business name.** Applied: spec Q41.309 and Q41.312, TADWS05 to 07 (the checks), 08 (`businessNameOf`), 09b (cases), 10b.
13. **No lifting by `businessName`.** Applied: spec Q41.309, TADWS07; lifting by `facts.brands` is recorded as a deviation from 14.7.
14. **Name before counting; never repaired.** Applied: spec Q41.312, TADWS10b.
15. **Errors that carry the prompt.** Confirmed: the adapter returns a 400 unchanged. Applied: spec Q41.313, TADWS10b with a stubbed 400.
16. **Repair marker.** Applied: `<repair n>`; spec Q41.312 point 6, TADWS09b, 10a, 10b.
17. **Canary markers must exist.** Applied: `seed` in the case format (09a), stored through `createItem` and `records.create` and read
    back by the runner (10a).
18. **The 30-second cache.** Applied in TADWS10a: a tenant per `setup` value and a fresh reader per case.

## Models

19. Applied: reviews of 03, 04, 10a and 11 at opus/high; build of 11 at opus/high; review of 01 at opus/medium.
20. Applied: TADWS09c1 to 09c3, twenty answers each; `recording.ts check` takes a range; rounds 2 and 3 likewise.
21. Applied where a brief asks for a replan (TADWS09d, TADWS13).
22. Applied: TADWS13 reads named headings with `grep -A 12`.

## Also settled while planning

- `plan.models` leaves out fable: `ab.mjs` moves a fourth attempt and a third review to the strongest listed tier.
- A builder agent cannot start another agent, so recording is a step of its own. What remains is in TADWS09d's `Limits of the
  recording:` and is carried into the build report.
- The spec said a live run leaves out every case with `firstTry: false`. That would drop all injection and canary cases, so it now
  says `quality` cases.

## `node autobuild/ab.mjs validate`: 0 errors, 3 warnings

- **The last step should be `accept`.** The acceptance run is TADWS13; TADWS14 writes the documents from its readings.
- **M1 has four steps and no `integrate` step.** They build one package in a line, each on the last one's tests; TADWS07 brings the
  parts together and its gate runs the whole example set.
- **M4 has four steps and no `integrate` step** (new with the split of TADWS10). TADWS11 runs everything end to end and may repair it, and
  TADWS12 attacks the whole.
