STATUS: DONE

# TIMPKS09E · O1's limits 0.45 and 0.05, the two wrong fields explained, a type given by the caller

The type rule uses 0.45 and 0.05. KIMP2b holds on all tables and on the held-out ones and stays missed on the fresh ones.
Both wrong fields of the fresh tables come from one rule, the match by kind alone (H7); both are judged ambiguous, nothing was repaired.
`proposePlan` takes the type of a table from its caller.

O1 outcome: LOWERED
Before any repair: READINGS {"KIMP2a":100,"KIMP2aHeldOut":100,"KIMP2b":{"right":78,"wrong":0,"type":83.6},"KIMP2bHeldOut":{"right":75.1,"wrong":0,"type":80.9},"KIMP2bFresh":{"right":49.2,"wrong":1.6,"type":66.6},"KIMP9":0}
READINGS {"KIMP2a":100,"KIMP2aHeldOut":100,"KIMP2b":{"right":78,"wrong":0,"type":83.6},"KIMP2bHeldOut":{"right":75.1,"wrong":0,"type":80.9},"KIMP2bFresh":{"right":49.2,"wrong":1.6,"type":66.6},"KIMP9":0}
KIMP2b: (limits 0.45 and 0.05) all tables right 78 % (288 of 369), wrong 0 % (0), type 83.6 % (51 of 61); held-out tables right 75.1 % (103 of 137), wrong 0 % (0), type 80.9 % (17 of 21). All within the limits (60, 2, 80 %)
KIMP2b fresh: missed on the fresh set, on right fields and on right types:

| Fresh tables | right fields (at least 60 %) | wrong fields (at most 2 %) | right types (at least 80 %) |
| --- | --- | --- | --- |
| 0.5 and 0.1 | 33.3 % | 1.6 % | 47.6 % |
| 0.45 and 0.05 | 49.2 % | 1.6 % | 66.6 % |

Both pairs of limits were fixed before the fresh tables were measured and the better of the two was kept, so their figure is slightly favourable.

Wrong fields: 2 of 126, 1.6 % (limit 2 %), each in a table that is expected to be, and was taken as, `organisation`

| Header | Kind | Given | Expected | Rule | Judgement |
| --- | --- | --- | --- | --- | --- |
| `Direktnummer` | phone | `phone` | open | by kind, H7, score 0.6 | ambiguous |
| `Kontaktens mejl` | email | `email` | open | by kind, H7, score 0.6 | ambiguous |

- The rule: the dictionary knows neither header, and neither is like a key or label. Each is the only column of its kind in its table, and the type has one free field of that kind, so the kind alone gives it.
- `Direktnummer`: a number that goes past a switchboard. It can be the organisation's own direct line or that of a person there; the header does not say whose.
- `Kontaktens mejl`: the address of the contact. In a list of organisations with one address a row, that is often the address used for the organisation. The dictionary settles it so on purpose: `Kontaktens e-post`,
  `Kontaktpersonens mejl` and `Contact email` have the concept `person.email`, which the e-mail field of `organisation` carries. Leaving only this spelling open would not change its synonyms.
- Why not `wrong rule`: H7 is not plainly wrong for any file. For a header in another language or an odd spelling it is right, and its tests pin it for named columns (`Reach`, `Dial`). It does have a weakness, see `For the chain session:`.

Fresh set: it still proves the shares of right fields and right types: no rule or header was changed because of them, and only the choice between the two pairs of limits rests on them (the sentence above). For wrong fields it is spent as a proof: the two columns have been looked at. Only those two were printed, with no cell and no other header
Given types: `types?: Readonly<Record<string, string>>` of `proposePlan`, table name to `typeKey` of a target. The table is not ranked; all other rules go on as if they had found the type, references included. An unknown `typeKey` gives no object and `{ kind: 'type_unknown', table, given: typeKey }`; a value that is no text gives the same with its text cut to 80 characters. Only own properties count; a name that is no table is ignored
Repaired: none
Fixture findings: none
For the chain session: H7 cannot tell a header it does not understand from one that names somebody else: the only address column of a file goes to the free e-mail field also under a header such as `Revisorns mejl`. On the 61 other tables it gave 1 field under a real header, a right one, and no wrong one; on the fresh tables it gave both wrong ones. Two ways out, both a change of a settled rule and so not made here: H7 only for columns without a header (`column_<n>`), or a concept of its own for a contact person's address and number, with the synonyms moved to it

Verify: exit 0
Verify time: 1138 s
Verify notes: this was the second full run. The first (1,467 s) had one failure outside this package: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", timed out after 120 s. Its file alone passed (40 tests). Between the two runs the container was restarted, and the global setup of the run of that one file closed 2,468 stale test tenants and deleted 27. No file was changed between the two runs. The cause of the time-out was not looked into further.

## Done when

1. **`pnpm verify` exits 0**, after the last change: `Test Files 1598 passed | 26 skipped (1624)`, `Tests 64138 passed | 48 skipped (64186)`, `verify: ok in 1138.0 s`, `exit 0`. None of the skips was added by this step.
2. **The four test files pass**, inside the verify and on their own: `propose.test.ts` 70 tests, 9 of them `types: …`; `kpi-mapping.test.ts` 3; `kpi-fresh.test.ts` 2; `tools/kpi/test/intake.test.ts` 7, 1 of them new.
   `kpi-mapping.test.ts` asserts all three limits and `mappingFailures(mapWithPlan)` equal to `[]` in both `KIMP2b:` tests.
3. **Limits agree** in `src/propose.ts` (`MIN_SCORE = 0.45`, `MIN_MARGIN = 0.05`), the one sentence of docs/design/part-40.md 14.3, the chain D line at the end of docs/DECISIONS.md and here. The dictionaries are unchanged.
4. **`pnpm exec tsx tools/kpi/intake.ts --print --gate` exits 0**; its last line stands above. It prints `MISSED KIMP2b fresh right: 49.2 %, limit 60 %` and `MISSED KIMP2b fresh type: 66.6 %, limit 80 %`.

The two tight O1 tests (9 of 20 yes, 11 of 25 no; one column of 20 yes, one of 25 no) both failed with 0.5 and 0.1 and pass now; the other `O1:` tests are unchanged and pass, `Name, Email, Phone, City` stays a question.

Step checks: those that read this report ran against its draft, before it was written to its place, because writing it is the last action. All 20 exit 0.

Deviations: none from the brief. Choices it left open, each in docs/DECISIONS.md:

- An unknown given type carries `given` also for a table that would have no object anyway (a repeated name, no name, after the fiftieth object).
- A value that `String` cannot turn into a text has its `typeof` as `given`.
- A given type that fits no column still makes an object, without fields.

Existing code (rule 14): nothing generic was written, so there was no search, no copy and no new dependency.

Skipped: none (no live checks in this step)
