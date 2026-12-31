# TAB3S07 · Review of the guard: can anything get past a limit?

## Outcome

Two agents that did not build it have tried to get a version past the hard limits, first you and then the required reviewer. What they found is repaired with a case each. After this step the start, the check before an act, the touch and the list are trusted by everything that follows: applying, prices, texts, sites.

You did not see steps TAB3S02a to S06b being built. Read the code as somebody who wants to break it.

## Read

- autobuild/steps/TAB3-common.md; docs/design/part-43.md sections 5.1, 5.5 and 5.7 only
- the code to attack: packages/experiment-rules/src/policy.ts; packages/db/migrations/platform/{4320,4321,4323}_*.sql, tenant/{4322,4324}_*.sql, their wrappers in packages/db/src/{contract,platform-api}.ts (`experiment_*`), `platformApiIn` there, and what was added to packages/db/test/client-role.extras.json, packages/db/src/tenant-tables.ts, packages/server-admin/src/restore/outside.ts and src/procedures/delete.ts; packages/server/src/experiments/{policy,kept,kinds,gates,locks,by,touch,guard-run,arm,tenant-arm,row,open}.ts and steps/recheck.ts; packages/server-admin/src/experiments/policy.ts and steps/recheck.ts; the start and `dropMove` in moves.ts, store.ts, tenant-store.ts
- the lines `Settled details:` and `Deviations:` of autobuild/reports/TAB3S0{2a,2c,3a,3b,3c,4,5,6a,6b}.md
- packages/server/test/isolation/client-functions.test.ts where it names `experiment_`; packages/server-admin/test/experiments/guard/memory-guard-home.ts for the test tools

## Owns

- packages/server-admin/test/experiments/guard-attacks.test.ts (new); repairs in the files listed above, each with its case; a repair of SQL is a new migration from 4325 on; docs/security/findings.json for a high finding (docs/HOWTO.md, "Close a security finding")

## Do not change

- packages/server-admin/test/experiments/{stories,guard}; every existing case of a test

## Interfaces: the attacks (each a case `TAB3 attack <n>: …`; add those you find from 13 on)

1. a test started while a list is saved, in every order of the two transactions, on a kind with and without a row 2. a draft changed between the amounts shown and the confirmation; a confirmation used for a second draft with the same rev 3. a share raised by `setShares`, by a stage after a drop, and by a replaced draft past `test_share_most` 4. a fourth AI test through two processes at once 5. a unit that asks for an act nobody named, with facts of its own that claim to be those of the version (`facts` of the caller against the kind's) 6. a limit code with the name of an object member, a currency that is not one, a value of another type written past the staff side 7. a process whose clock is 9 seconds ahead or behind; a cached list with a newer test, a cached test with a newer list 8. a touch reported for another test, another kind, a version that does not exist, by a tenant for the platform's test: what can a lying caller reach? It may bring back a version in use and nothing else 9. a drop, a new stage and a unit's draw at once: is a unit ever noted with a version whose share is 0 in the stage it was drawn in, or two stages with one number? (A process may draw in the stage before for 10 seconds; the database takes every stage of the test with its exact share.) 10. `none` answered where a version in use is allowed: an empty list, a new currency, a code added by a deployment, a kind without `currencies`, a database that is gone and comes back 11. a page that keeps an answer of `tenantArmsFor` for a minute 12. one writer: a second way to change mode or list, through SQL functions, drizzle, a job, an import, the restore of a tenant

Rate each finding high, medium or low. Then **plant three faults of your own** in the product code, one at a time, and see that a test fails; where none does, add the test. Take the faults back.

## Done when

- `node autobuild/steps/tab3-checks.mjs attacks 1 12 packages/server-admin/test/experiments/guard-attacks.test.ts` passes
- `told platform list,start,arm,touch …/platform-guard.test.ts` and `told tenant start,arm,touch …/tenant-guard.test.ts` pass
- `pnpm test packages/experiment-rules packages/db packages/server/test/experiments packages/server-admin/test/experiments` passes; `node tools/kpi/experiment-rules.mjs --only KTB6 --gate` exits 0
- the three phases and one full `pnpm verify` exit 0; no finding of this track is open at high
- the report has `Verify: exit 0 in <n> s`, `Attacks:` (a table: attack, what was tried, result), `Findings:`, `Planted:` (the three faults and what saw them), `Rule 14:`, `Settled details:`, and `Plan changes needed:` (which of the briefs TAB3S08a to S16 no longer match the code, or "none")

## For the reviewer (the required review; read this whole section)

This is the independent review of the guard by point 3 of the list in `autobuild/COORDINATION.md` section 13: the hard limits and the check before a version acts. It covers this step **and** TAB3S02a, S02c, S03a, S03b, S03c, S04, S05, S06a and S06b, which had no review of their own. `git log --oneline -E --grep='^TAB3S0[2-6][a-c]?: '` gives the commits.

**Two passes, to keep your context small.** First docs/design/part-43.md 5.1, 5.5 and 5.7 and the product code under "the code to attack", as it is now, before any test or report. Write down for each of the eight rules which line holds it. Then read what each step had to do, `autobuild/SPEC.md` Q43.301 to Q43.307 (for you this replaces the ban in TAB3-common.md), and a test only to answer a question you have. Leave out locales, `pnpm-lock.yaml`, `tools/contract-frozen.json`, fixtures and drizzle definitions.

- The rules: is any condition of the guard written outside `packages/experiment-rules`, or different in SQL (4323) and TypeScript?
- `guard-run.ts`: can the rounds end with a draw made and not answered, a check answered for another version, or an old value taken for a new one?
- The transaction of the start: what is locked, does it keep the one lock order of TAB3-common.md, and what is seen at `read committed`? The tenant's start, which locks nothing on the platform. Does anything inside a platform transaction take a second connection (TAB3-common.md, "Connections"), a kind's `current` and `facts` among them? Does anything open a change inside a change?
- Two calls that note a visitor and the person he becomes at the very same moment can both count (TAB3S06a says why nothing is done about it): is that still harmless in the code as it is?
- Rights, `search_path`, nulls and long texts of the three functions; what a caller of the client role can do with them at worst; whether adding `experiment_policy`, `experiment_touch_counts` and `experiment_touch` to the frozen list is right, and whether the rows in the table of `docs/contracts/tenancy.md` §3 say what the functions do. Name both frozen files by their full paths, `packages/db/test/contract/platform-api.test.ts` and `docs/contracts/tenancy.md`: `frozen.mjs --reviewed` looks for them in your report.
- Everything that ends in a challenger being given: list the ways, and for each what a missing member, a thrown error or a late read does.
- **Plant one fault of your own**, not one of the builder's, and say what saw it: the line `Own fault: …`. Take it back.
- Repair what is wrong, with a case each. **If you changed a file outside `docs/` and `autobuild/`,** run one full verify when all is final: `bash autobuild/steps/tab3-verify.sh start TAB3S07.review`, then `… wait TAB3S07.review` until exit 0, and write `Verify: exit 0 in <n> s` into your report.

The report `autobuild/reports/TAB3S07.review.md` has one section per step with the verdict, and at the start of a line `Model: fable` or `Model: opus` and `Own fault: …`.

**Which model.** Fable at high. The plan says `opus` until the review is due, so that no retry of any step can reach Fable; the track session switches it (plan.json, `notes.models`). When the week's Fable usage is 70 % or more, or cannot be read, it records that instead: the review runs on Opus at high and the reviewer adds this line at the end of `autobuild/FABLE_OWED.md`, which the gate asks for:
`| TAB3 | TAB3S07 (review) | independent review of the guard on the server: hard limits, the check before a version acts, touches, the staff's list (guards of part 43; done on Opus at high) | git log --oneline --grep '^TAB3S0' |`

- A point to judge, from TAB3S03c's report: it changed `modeKeyOf` in packages/server/src/experiments/policy.ts and rewrote one case of TAB3S03b, because GS03 and Q43.302 say a kind may follow one that is not registered yet. Such a kind now has the mode staff stored for the followed one, else `staff_first`. Check that no path gives `ai_applies` without a stored word of staff (the family `automation` excepted) or with an incomplete list, and that docs/DECISIONS.md no longer says the old rule as if it held.

- In the second pass read "Deviations" in the report of every step from TAB3S02a to TAB3S06b and judge each. Two from TAB3S04 first: the tenant home tells GS12 with one limit per currency code, because `defineTestKind` allows no `per: 'currency'` there (does the story still prove what it says?); and the two cases of gates.test.ts that went with `passGatesForTests` (is what they proved still proved, or was a test weakened?).

## Out of scope

- Applying, undoing, the watch, staff procedures (TAB3S14 reviews them); isolation attacks across tenants beyond those above (TAB3S13).
