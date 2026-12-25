Checks: exit 0

Two problems found, both changed. No full verify, as TADK-common.md says: only `packages/ads` and docs/DECISIONS.md changed.

## Found and changed

1. **SHOULD, end day at LinkedIn read from the wrong object** (`packages/ads/src/diff.ts`). Q41.110: at LinkedIn `dailyMinor` and `endDay` are those of the ad group. The budget was read there, the end day from the campaign whenever the campaign showed one. With 2027-03-01 at the campaign, 2027-01-20 at the ad group and 2027-01-31 in the plan, `set_end_day` moved the ad group's end day *later*, which this function must never do; the other way round (2027-01-20 and 2027-03-01) nothing was said although the ad group ran past the plan's day. Now the ad group whose budget counts gives the end day too. Three cases added; all three failed on the code as built.
2. **SHOULD, a changed member could still be ignored unsaid** (comment on `planVersionProblems`). A version leaves `c2` out (paused), the next has `c2` again with another bid or targeting: compared with the last version alone there is no problem, and `planChanges` switches the old campaign on with its old bid or targeting. The signature is fixed and a `LiveObject` does not hold these members, so the comment now tells the caller to run the function against every version saved before; that finds it. One case shows both answers.

Both are in docs/DECISIONS.md under `TADKS07 (review)`.

## Worked out by hand from the spec and compared with the code

- Budgets 1000, 2000, 3000, 4000 to 1500, 1900, 3500, 3900: c2, c4 (lower), then c1, c3. Same.
- LinkedIn, plan day 2027-01-31: ad group on 2027-01-20 gives nothing, on 2027-03-01 one `set_end_day` with the campaign's id. Differed (1), same now.
- New text: `pending`, `limited`, `rejected`, `unknown` pause nothing; `approved` gives one `plan_replaced`; back to the old text gives one `plan_resume` and one `plan_replaced`, no create. Same.
- Campaign `removed` or in another account, with a new budget, end day, ad group and ad in the plan: no change, one problem at `/campaigns/0`. Same.
- Second whole campaign under `c1`: one pause, of the larger id, none for what is under it. Same.
- LinkedIn, ad group `g2` in the plan and `g1` running: `changed_in_place`, no create, `g1` stays, a third one is paused. Same.
- Paused campaign: on again for `plan` and null only. Paused ad group, keyword, ad: for `plan` only. Same.

## Also checked

- Order of the changes, the keys, no dependence on the order of `live`, doubled ids, objects without a parent, copies under copies.
- The tests assert whole answers and most apply them and ask again. The property has 2,000 pairs (10 seeds of 200). 12,000 more pairs with 60 other seeds passed after the change (not kept).
- The seams the builder lists: agreed. The deviations (`plan_end_day`, `account_unknown` in place of a pause whose platform cannot be known, `/goal`) are named, not hidden, and the reasons hold.
- No frozen contract file changed. Nothing was copied. No `Mended:`, `Fixture corrected:` or `Reference corrected:` line in this step.

## Left, for the track

- `account_unknown` with `reason: 'still_runs'`: that campaign keeps spending until the caller pauses it. Money depends on the caller here; a member `platform` on `LiveObject` would close it.
- `Found in an earlier step: change.test.ts, landing.test.ts, diff-create.test.ts: fc.assert is not awaited`: true (fast-check 5.0.1 returns a promise). Not changed: diff-create.test.ts is frozen here and the others are outside this step.
- Plan changes needed: TADKS19 (documents) should say that `planVersionProblems` runs against every version saved before.

## Commands

- `pnpm test packages/ads/`: 13 files, 1,341 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `tadk-checks.mjs exports TADKS07`, `signatures planChanges`, `mended TADKS07`, `time 8` (6.4 s): pass
