STATUS: DONE

Repairs after the two reviews on Fable (`TSI1S11.fable.review.md`, `TSI1S12a.fable.review.md`), 29 December 2026.

1. **S12a finding 1, `packages/automations/src/content.ts`.** The rules of a fixed definition are copied once from its own data and every judging uses that copy.
   The reviewer's trial was right but not complete: it copied a part one level deep, so a list inside a part (`of`, `placeholders`) and `toolNames`
   were still the object of the caller. The copy now goes all the way down, and "is it frozen" is asked before anything else is read.
   Tests in `judged.test.ts`: a rule a proxy answers (four places), a rule that is inherited (two). Red before; with the trial alone, the first was still red.
2. **S11 finding 1, `memory.ts`, `with-version.ts`.** New optional member `failureCodes` of `AutomationDef` (different codes `^[a-z][a-z_]{0,39}$`, checked by
   `defineAutomation`); `new VersionFailure(key, code)` takes a code the automation `key` names, anything else is `error`, asked again before the record is written.
   The key is needed because the message is made in the constructor. No product code throws a `VersionFailure`, so `knowledge.extract` names none; the tests' definition
   (`test/automations/support.ts`) names the one it uses. Changed too: `TSI1-contract.md`, one line for the recipe in `TSI1S14.md`.
   Test: "TSI1 attack 7: only a code the automation names ..." in the isolation file; red with the old rule planted.
3. **S11 finding 3, `queue-results.ts`.** The pass reads the billing stage of each due tenant (`platform_api.billing_state`, in the platform's own query) and asks main's
   `accountOpen` of `@erp/jobs`, as the runner and the schedules do. Who is left out takes no place of the 200: the pass reads on within its time. The totals stay due, so
   a tenant is found again by the first pass after its account opens. Three tests, red before: who is left out and found again; 201 shut tenants before 201 open ones; time
   that runs out among those left out.
4. **Not repaired**, one line each in `autobuild/FINDINGS.md`: TSI1-S11-F2, TSI1-S12a-F2, TSI1-merge2-F1. No migration was changed or added.
5. `autobuild/FABLE_OWED.md`: the two rows of TSI1 are off the list. `autobuild/handoff/TSI1/HANDOVER.md`: written anew, 27 lines.

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck` / `--only lint` / `--only check` | exit 0 / 0 / 0 |
| `node autobuild/steps/tsi1-checks.mjs tests packages/automations/test packages/server/test/automations packages/server-admin/test/automations packages/server/test/isolation/automations.test.ts` | exit 0, 1,292 passed in 38 files |
| `node autobuild/steps/tsi1-checks.mjs fixtures` | exit 0 |

After these runs only one comment in `define.ts` was reworded (Biome run again, clean). Not run: `pnpm verify`, `split`, K1, K2, the browser suites.

Deviations: `docs/design/part-44.md` section 7.1 does not have `failureCodes` (design files are not edited by a step); S14 records it as a decision.
The existing tests that made a `VersionFailure` pass the key now; none was loosened. In the case with an address or a text as a code, the good code
is now `answer_not_readable`, because `fine` is named by nobody.
Left as it is: the code of an error a figure throws (`results_failed`, a log line) is still judged by its form (`safeCode`); such codes come from drivers and cannot be named.
The hourly pass does not ask for the feature `automations.trials`; the finding was about accounts only, and without the feature the runner drops the job.

For the documents (S14): the member `failureCodes`; the account rule of the hourly pass.
Frozen files changed: none. Searched: `accountOpen`, `billing_state` in main, both reused; no dependency, nothing copied.
