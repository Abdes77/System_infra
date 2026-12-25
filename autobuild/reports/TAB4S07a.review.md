# Review of TAB4S07a · Staff: proposals.list, ai.get, ai.set, decline, and two alerts

One inaccuracy found and corrected (a comment and a decision line). No behaviour was changed, so no test was added.

No frozen contract file and no path the builder may not change was touched, by the step or by this review.

`P` is packages/server-admin/src/procedures/experiment-proposals.ts, `T` is packages/server-admin/test/experiments/propose/procedures.test.ts.

## Found and changed

1. **Low, documentation.** packages/server-admin/src/experiments/propose/alerts.ts (header) and docs/DECISIONS.md said that a tenant's proposal never waits. The AI never brings one to `waits`, but staff can, with a `too_few` one (brief of TAB4S07b). That there is no alert for it is right and stays. The comment now gives the true reason, and one line was added at the end of docs/DECISIONS.md.

## The questions of the brief

- **What may each role do.** The four permissions are as the brief says (packages/api-contract-admin/src/contract.ts lines 2292, 2308, 2320, 2324). `owner` does all four. `support` holds `experiments.read` only: it lists, also a tenant's with the record, and reads the settings; it can neither decline nor set. `experiments.manage` without `experiments.read` declines and sets and reads nothing, as with the existing moves; the answer of a decline is the new `rev` only. No other role gets anything (T lines 522, 544; permissions.test.ts). A tenant owner's session gets 401 from the staff API and 404 from its own (T line 601).
- **What of a tenant leaves without the record.** No content, subject or reason.
  - The list: `lookInto` (P line 104) checks the tenant, writes the log row and then the record of the look; the only query on `tenant.experiment_proposals` comes after it. When the record fails, the answer is 500 with nothing of the tenant (T line 564).
  - A decline writes the tenant's log row (`staff_access.tests_write`) before the tenant is read (P lines 154, 155), but no record of a look. It answers a `rev`, or that the proposal does not exist, was changed or is in the wrong state. This is what `experiments.stop` does.
  - `ai.get` gives the month's cost per kind, for a tenants' kind the sum of all tenants. While one tenant alone uses a kind, that sum is its own: numbers, no words, and asked for by the brief.
  - The alerts read platform tables only. Their params are a proposal id, a day and a month.

## What else was read

- **Decline of a platform proposal** (P from line 133): move and audit row share one transaction, the clock is read on the same connection, and the question whether the row exists is asked after it, so the pool of four is not blocked. Eight calls at once give one 200 and seven 409.
- **Order of refusals:** ids, then the tenant (`NOT_FOUND`), then the row; another `rev` is `changed_since`, a state off the ways `wrong_state`.
- **Amount** (P line 197): negative, too large, fractions and amounts not in whole cents are refused before the database is asked. The generated input of the three shared suites cannot save.
- **Paging:** by `id` alone; a cursor holds an id and the name of its list and is refused by the other lists. `newId` keeps the order inside one millisecond, so the paging test does not depend on chance.
- **Audit:** both reads are in `READ_ONLY_PROCEDURES`; the rows of `decide` and `ai.set` hold ids, numbers, the switch and the word `decline`.
- **The changed case in packages/server-admin/test/fleet/alert-rules.test.ts**, which the builder asked to have looked at: acceptable. It leaves out the open keys of the two new rules only, because files of this track may have a waiting proposal at that moment. Their codes, intervals, params and number are still checked there, and their behaviour in propose/alerts.test.ts.
- **Other exact lists:** each grew by the new entries only. The place of the two rules before `ADS_WRONG_ACCOUNT_RULE` is needed by ads-rules.test.ts.
- **Second copies, stubs, third-party files:** none found. The exports of experiments.ts change no behaviour.

## Run

- Before the correction: the first command of the gate, `tab4-checks: 1241 tests passed, with every story, attack and count asked for`.
- After it: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0; the `names` command for docs/DECISIONS.md passes; propose/alerts.test.ts and tenant-access/logged.test.ts: 94 tests passed.
- Not run: `pnpm kpi:k2 --gate` and the full `pnpm verify`. The correction is a comment and a document line, and the common page of the track leaves the full run to the next building step.
