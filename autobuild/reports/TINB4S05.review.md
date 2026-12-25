# TINB4S05 review: assessment rules

Verify: exit 0 in 1492 s

The full run after the repairs: 58348 tests passed, 50 skipped, 0 failed; `leads.test.ts` 32 of 32,
`rules.test.ts` 19 of 19 (0.04 s together), `settings.test.ts` 48 of 48, `packages/scheduling/test`
31 of 31. `--only typecheck`, `--only lint`, `--only check`, `check:no-crm-code` and `check:licences`
pass; the brief's `grep -n "contact"` prints nothing.

**The order of reading was not kept.** The brief asks the reviewer to write down findings before
opening `autobuild/reports/TINB4S05.md`. I asked for it together with the brief and so had read it
before the diff. The findings below come from the diff, the source and the comparison, but they are
not those of a reviewer who had not seen the builder's report.

## Problems found and repaired

1. **A served lead could be turned away (medium).** `zipCodeOf` read five digits after a number and a
   hyphen as the ZIP code ("10 Main St Unit 5-12345", "78704-12345 Austin"); the source's `zipIn` does
   not. With postal codes set, such a lead became `not_a_fit`, `out_of_area`. Repaired in
   `packages/scheduling/src/rules.ts`, which also corrects the travel rules that use it. Cases added in
   `availability.test.ts` and `rules.test.ts`.
2. **Two cases had lost a fact the source scores (low, test only).** Cases 8 and 15 of `leads.test.ts`
   dropped the budget because the source gives it as a band. The source scores a band and an amount in
   it the same, so they now carry an amount in that band. Expectations, now equal to the source's:
   case 8 is 100 (was 92) in both settings; case 15 is 88 (was 79) in both, and its strict status is
   `qualified` (was null), because 88 reaches 80.
3. **The edge of the qualifying score was not tested (low).** Case added: 92 qualifies at 92, not at 93.

`THIRD_PARTY.md` (row of `rules.ts`) and two `TINB4S05 (review)` lines in `docs/DECISIONS.md` follow.

## The scores against the source's own `assessLead`

Run in the scratchpad (`/tmp/claude-0/s/147739543740/scratchpad/s05diff`), nothing copied here. In the
source every left-out criterion has weight 0 and is not required, there are no adjustments, and the
credit for an unknown answer is 50 %. Weights of name, phone and email are custom criteria there.

| Compared | Cases | Equal | Different |
| --- | --- | --- | --- |
| The source's own 15 leads, its own fields, two settings, with its default budget bands | 30 | 29 | 1 |
| Every `assessLead` call of our two test files (determinism case aside), all bands "ideal" | 50 | 50 | 0 |
| Generated leads and settings (seeded), all bands "ideal" | 5000 | 4971 | 29 |
| `mergeFields`, quoted facts, generated | 15000 | 15000 | 0 |

Before the repairs: 25 of 30, 46 of 46, 4924 of 5000. The generated set has every fact known, missing,
guessed, declined and unquoted; the budget below, at and above the minimum; each action; services
offered, unlisted and not offered; the area inside, outside, unverified and without restriction.

Allowed differences:

- **Budget bands** (case 4 under the defaults: source 79, ours 88; with the source's default bands
  also one call of "drops a budget in any other currency", 50 against 58). The source gives half for
  a budget under $1,000. TINB4S02 left the bands out, and the brief holds a budget only against
  `budgetFloor`.
- **Puerto Rico** (all 29 generated differences, and 5 disqualify codes and statuses that follow). The
  brief names `US_STATES`, which holds PR; the source does not know it as a state.
- **Unknown credit.** The source's strict setting gives 0 %; here it is the constant 50 %
  (`docs/DECISIONS.md`, TINB4S02), so the strict scores equal the source only at 50 %.
- **"TX-78704"** (16,800 checks of addresses alone): ours reads the ZIP code, the source none. That is
  what main's `zipCodeOf` did before, and it is right. The other address differences are Puerto Rico.

## The status

Ours equals the brief's three conditions in all 50 calls, and in the generated set but for the 5 of
Puerto Rico. Where that differs from the source's outcome:

- **Null where the source says "contact later" (its status `qualified`):** a required answer was
  declined (case 5), the score is below the qualifying score (case 9; the source's own strict setting
  turned that one away as `low_score`), or a not-a-fit judgement `other` with required facts open.
- **`qualified` where the source holds booking back:** an unverified area or unlisted service, a
  `contact_later` finding, or the judgement `other`, with every required fact known and the score
  reached (case 15). The reasons say so. Case 3 too, but there the source holds it back for the
  decision maker, a left-out subject. TINB4S07a's brief already tells its builder about the
  findings, not about `other`: such a lead can be written as `qualified` too.
- **Null where the source books:** only `phone_or_email`, which the source does not have.

## Also checked, nothing to change

- The cuts: 15 and 7 source cases left out, each in a left-out subject and named in `docs/DECISIONS.md`.
- No fact without a quote counts, for the score, the requirements, the area or a disqualification.
- No customer text in `reasons` or `missing`: only labels, amounts, state names and the radius.
- No duplicate of main's text, amount, ZIP or state code. No secret, database or model call.
- No frozen contract file changed.

One slip in my own tooling: the first run of the comparison bundle also started the repository's
`migrate` command on the local database. It applied 0 files. The later runs do not start it.
