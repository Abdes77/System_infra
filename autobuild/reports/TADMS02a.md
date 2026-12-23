STATUS: DONE

# TADMS02a · Attack cases first

125 cases in eight files, one per point of Q41.1284. Built in a worktree as the second of a pair
(contract section 3) and joined in the main checkout by the orchestrator, which made the full run
below after the join. None of the cases is run yet; each is run by the step it names.

Verify: exit 0 in 1511 s (1552 test files, 59393 tests)

## Done when

The commands of this section were run by the builder in the worktree, on the files that were joined.

- **Ids unique and well formed, each group present, every member filled, `managedCase` throws.**
  `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/attacks/cases.test.ts`
  → `Tests 129 passed (129)`, `tadm-checks tests: ok`.
- **`attacks --complete` passes.** → `attack cases: 125, asked for 0, not yet run: …`,
  `tadm-checks attacks: ok`. All 125 are listed as not yet run, as expected at this step.
- **The report lists per group what was left out:** see `Left out:`.
- **The plan's other commands.** `free` → `2 files read`, ok. `contract` → `2 copies`, ok.
- **`node tools/verify.mjs --only typecheck`** → exit 0 in 32.6 s; **`--only lint`** → exit 0 in 4.7 s;
  **`--only check`** → exit 0 in 90.5 s; **`scope TADMS02a`** → ok.
- Besides: the package's `tsconfig.json` covers `src` only, so typecheck does not read these test
  files. `npx tsc --noEmit --strict` on `cases.test.ts` with the options of the base config → exit 0.

## Cases per group and step

| Group | Cases | Steps |
| --- | --- | --- |
| foreign-ids (M1) | 15 | 04, 05a, 11a, 13a, 13c, 16b, 19b, 23a, 25, 26, 27 |
| hand-accounts (M2) | 14 | 14, 15b, 15c |
| pages (M3) | 24 | 16a, 16b, 23a |
| swapped-ids (M4) | 16 | 09, 21, 23a |
| lying-platform (M5) | 15 | 14, 15b, 19b, 20c, 24 |
| greedy-tenant (M6) | 16 | 04, 11a, 11b, 12b, 13c, 14, 16a, 19b, 21, 23a |
| leaks (M7) | 14 | 05a, 05b, 11a, 11b, 12a, 12b, 13a, 14, 15c, 23b, 24, 26, 27, 28 |
| people (M8) | 11 | 11b, 12a, 23b, 25, 26, 27 |

The brief's additions: two tenants enter one account M2-5; T1 gets the account made for T2 M2-2; a
Page granted or pending before we asked M3-3, M3-4; a deleted tenant's slot M1-10, M2-9; our marker
in an account of another manager M2-4, M5-5; a list with another account beside M4-10, M5-9; a
transfer back whose answer names another account M4-4; `force` in doubt M8-9; the trade changed after
`allow` M6-8, M6-9, M6-11; `deposits.*` with `manage` only M8-5; a name that looks like a marker M2-7.
The eight cases of "Who connects it" are M3-10 to M3-17, as answers of `pageProof` over time.

Left out: nothing the brief names; every point and every addition of the brief has a case. Thought of and not written as a case, per group:
- foreign-ids: `accounts.request`, `accounts.hold`, `identities.enter` and `details.set` with a foreign
  tenant. They take the tenant and the platform as their only ids of ours, so there is no foreign id
  to give; a Page of another tenant is in `pages`.
- hand-accounts: a wrong currency on its own (no other tenant is involved; it is in the "Done when" of
  TADMS15c).
- pages: the exact borders of 48 hours and 180 days (rules, not attacks; "Done when" of TADMS16b); the
  proof through both tracks with TADI (the brief says it is not one of these cases).
- swapped-ids: `listTrades` and `findAccounts` (they name no account).
- lying-platform: a found account in another currency (a bullet of Q41.1224, which `find.test.ts` of
  TADMS15b covers); amounts beyond a safe integer (the wires' part).
- greedy-tenant: amounts and money timelines beyond M6-7 and M6-15 (TADMS02b).
- leaks: `invoices.put` telling whose an account is, apart from what M1-15 checks of the answer
  `unknown`.
- people: `managedSettings.set` on `tiktokTradeList` and on an old version (not a question of rights;
  named in the brief of TADMS26); staff without any advertising right (the staff matrix).

Settled here, for the reviewer: the spec does not say these word for word, the case fixes an answer.
- M5-5: an account with our marker under another manager is not adopted while in doubt. The spec
  demands "under our manager" only for accounts made by hand. The case says "not made, no row, no
  slot" and leaves the state open.
- M2-1, M2-5, M2-11: `account_in_use` or `name_mismatch`, because Q41.1226 gives no order of the tests.
- M2-12: `enterAccount` from `sending` is refused; the spec names no code, nor does the case.
- M4-3, M4-4, M4-7: an answer that names another account counts as in doubt, raises the alarm and is
  not sent again; "nothing is sent" of Q41.1211 cannot hold after the call.
- M1-3: `accounts.enter` and `accounts.close` for a tenant without a request answer `NOT_FOUND`.
- M5-14: one id on two pages of the list is not `account_twice`.

Rule 14: nothing generic to look for: data and a small typed reader. No package added, nothing copied.

Deviations: three, none of them in what the cases demand:
- About 2,240 lines instead of the 770 the contract aims at; about 2,130 of them are JSON with one
  fact per line. The cases are data, and there was no cut that would leave whole points covered.
- `given`, `attempt` and `expect` are lists of sentences, one fact each, so that a test can set up and
  check them one by one; the brief names the members but not their type.
- Two slips against "one run at a time" in the worktree: I started `tools/verify.mjs --help` once by
  mistake (an unknown argument; it ended without running a phase or leaving a file), and one
  `npx biome check --write` on this folder (16 ms) ran while the other builder's `--only typecheck` was
  running. All checks above were run again when no `tools/verify.mjs` was running.

Also changed: none

Provides: `managedCase(id: string): ManagedCase` (an unknown id throws) and `managedCaseGroups: readonly ManagedCaseGroup[]`, from `packages/server/test/advertising/managed/attacks/cases.ts`, with the types
`interface ManagedCase { id: string; title: string; given: readonly string[]; attempt: readonly string[]; expect: readonly string[]; step: string }` and
`interface ManagedCaseGroup { group: string; cases: readonly ManagedCase[] }`. The head of the file
describes the cast (T1, T2, the clock, the ids, what `[T1 google/1]` stands for).

Lines for docs/DECISIONS.md: three, added at its end by the orchestrator when the work was joined.

Skipped: none
