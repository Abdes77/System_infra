# Review of the plan of TIMPL1 (22 December 2026)

Three read-only critics on Opus at high (completeness and architecture = A, step design = D, models and
cost = C). "Apply" goes to the planning agent; line numbers are those of the first version of the briefs.

## Apply

| # | Mark | Finding | Change |
| --- | --- | --- | --- |
| A1 | MUST | The staff audit summarises the raw request (`packages/server-admin/src/app.ts:438`), `REDACTED_INPUT` matches the exact key only, and a plain `z.object` drops unknown members and succeeds: `publish {..., headers: [...]}` is kept word for word | S04 item 2: the inputs of `publish`, `reject`, `rename`, `retire` are `z.strictObject`. S02 `case 37:` a case each for `publish` and `reject` with an extra member holding the planted word: refused, the word in no row of `platform.staff_audit`. Gate count raised in S02 and S04 |
| A2 | MUST | `p_unfamiliar` has no count or length: a free-text way into a platform table. Nulls are not named; a `not null` failure prints the row; a check over an array with a null element passes | S03 item 2 names what gives `INVALID_OFFER`: any null argument; null element or more than one dimension in either array; body no object or too large; signatures not 1 to 20, not 64 lower-case hex, or doubled; `p_unfamiliar` over a fixed count (for example 2,000) or an entry empty or over 60 characters. The same limits as table checks. S02 `case 20:` null for each argument, null element in each array, an `unfamiliar` entry of 5,000 characters; message, detail and hint free of the planted word |
| A3 | MUST | The same offer id from two workspaces at once: different tenant locks, so 23505 with the id in the detail | S03: `on conflict (id) do nothing`, and a deterministic test: B offers A's id while A's insert is uncommitted; no error, A's row unchanged |
| A4 | MUST | Only `publish` and `retire` take the lock. `reject` reading `offered` and waiting for a publish can leave a published profile without a standing offer | S03 item 3, S04 item 5: `publish`, `reject`, `rename`, `retire` take the lock first and read state only after it. S02 `race:` add publish against reject of one offer, and joining a profile while the offer behind it is withdrawn. Gate counts raised |
| A5 | MUST | K1 cannot swap the offer id: `TenantIds` (`isolation-inputs/types.ts`) has none | S03 item 6: `intakeOfferId` in `TenantIds` and in `ids` of `world.ts`; `p_offer_id` of `_offer` and `_withdraw` swaps it; `p_tenant_id` of these two swaps `FOREIGN` only, reason in a comment as `billing_notice_sent` does; `_offers_of` swaps `tenantId`, listed as `trusted` |
| A6 | MUST | The SQL function checks only size and object, so one closed or unreadable offer breaks the staff queue, and `template` is unchecked free text | S04 item 2: `template` and `tables` come from `readLearnedBody`, both null when the body is gone or fails; `offer` answers `body: null`, `readable: false`; no raw text of the row in any answer; of `unfamiliar` only entries that pass `headerIssue` are shown, the rest counted. Item 7: a test with one such offer among good ones |
| A7 | SHOULD | An offer going back from `published` to `offered` by itself tells its workspace that another one withdrew | S03 decisions and THREAT_MODEL name it as what remains of L9 against L7; S06 item 1 lists "a state that changes by itself" |
| A8 | SHOULD | A withdrawal that arrives before its (retried) offer is lost, and the text then stands | Decided: `withdraw` keeps the id (a row `withdrawn`, no text) so that a later `offer` of it does nothing; such rows count under a limit so that they cannot grow without end. An id of another workspace: nothing, no error. A test, a decision line |
| A9 | SHOULD | `offer` does not ask for an active workspace; `deleteTenant` takes no lock | S03 item 2: active tenants only, `for no key update`; `withdraw` and `offers_of` also work for a closed one. Item 5: the lock directly before the delete line |
| A10 | SHOULD | "Names no tenant" is proven by the text of one block only | S03 item 7: a catalog test over columns, constraints, indexes and comments of `platform.intake_profiles`: nothing matches `tenant\|workspace`, no foreign key at all |
| A11, D13 | MUST | The lock helper: `client-functions.test.ts` wants every function in schema `platform` as SECURITY INVOKER with exactly `search_path=pg_catalog,platform,pg_temp`, no dynamic SQL; S02 does not know the helper | S03 item 3 says so, revoked from public, granted to `erp_admin` by name; `case 26:` asserts `erp_client` is refused. S02's surface names the helper and the order (advisory lock, then offer row); race cases hold the offer row and wait by reading `pg_locks` |
| A12 | SHOULD | The profile name goes to every workspace, checked for length only | S04 item 2: one shared check for `publish` and `rename`: trimmed, not empty, no `\p{C}`, refused with a code when it reads as an e-mail address, web address or phone number. `case 38:` titles in `procedures.test.ts`. When joining without `replace`, `name` is ignored |
| A13 | SHOULD | `jsonb` text has spaces after colons and commas, so a body the format takes can be refused by the table | One rule, with a decision line and a test in S03 with a body at the format's edge |
| A14 | SHOULD | Nothing tests the four typed wrappers; `CODES` in `packages/db/src/platform-api.ts:50` is not named | S03 item 4 names `CODES`; item 7 calls all four through `PlatformApi`, the three codes arriving as `PlatformApiError` |
| D1 | MUST | `report()` wants text after the start, S07 passes the whole line `Deleted files: none` | Start `Deleted files:` |
| D2 | MUST | `tools/seed/platform.test.ts:14` pins `OWNER_BY_DEFINITION`; S04 protects all of `tools` | Protect `tools` but for that test (`tools/seed/platform.mjs` stays protected); name it in Build 1 and in the gate line of `staff-roles.test.ts` |
| D3 | MUST | Two more pinned lists: `packages/server-admin/test/gate/gate.test.ts:191`, `test/overrides/no-record-data.test.ts` | Name both in S04 Build 2; writes there use ids that do not exist |
| D4 | MUST | An edited 4030 breaks `migrate` on `erp_dev` and `erp_test`; HOWTO has no rebuild instruction | The exact commands for this container's own local databases only, for builder and reviewer |
| D5 | MUST | The proof of the full run can be stale or only claimed | `verify()` reads the log's last line (`exit 0`; non-zero for the red steps) and, in the build phase, fails when a changed file outside `autobuild/` and `docs/` is newer than the run's start. Briefs: any code change after the full run needs a new full run |
| D6, C4 | MUST | The reviewer gets contradictory orders about the full verify; a reviewer's change in S06 would be verified by no one before S07, which may not touch code | One section "For the reviewer" in each brief: a reviewer who changes code runs the full verify, copies JSON and log, and says so; one who changed nothing leaves the full verify to what ran and runs the step's own checks |
| D7 | MUST | Report lines must be one line at column 0 | Said in every brief, with an example |
| D8 | SHOULD | `kept` matches comments and crosses lines | Match only titles inside a call of `it`/`test` |
| D9 | SHOULD | `cases passed` ignores failures outside a case | Also exit status 0 and every file `passed` |
| D10 | SHOULD | The helper is not guarded | In `protect` of all steps; the reviewer confirms that `autobuild/steps` is unchanged |
| D11 | SHOULD | S05's brief allows edits the plan reverts | Limited to `attack.test.ts`, else BLOCKED |
| D12 | SHOULD | Hidden dependency on a shared test helper | S02 also creates `packages/server-admin/test/intake-profiles/support.ts`; S04 and S05 read it |
| D14 | SHOULD | S01's gate needs a database it does not start | `pg_ctlcluster 16 main start` in front |
| D15 | SHOULD | S07: two checks accept a missing result | (a) `out=$(git diff ...) && test -z "$out"`. (b) log of `accept:run` kept; after a time-out rebuild the test database and run once more; the line `Verify over the limit:` names any test that failed, or `no test failed before the limit` |
| C7 | SHOULD | Cheap checks stand after the slow ones | Order: report, verify, kept, docs, greps and diffs, typecheck/lint/check, migrate, cases, folders, K suites |
| C10 | SHOULD | Reading lists name very large files without a place in them | "Never read these whole", with anchors checked in the code (world.ts, both `contract.ts`, `platform-api.ts`, ARCHITECTURE, BUILD_REPORT, RUNBOOK, HOWTO) |
| C11 | SHOULD | S01 reads RULES.md twice | Line removed |
| C12 | SHOULD | Waits of 540 s lose the prompt cache | `timeout 240` |
| C13 | SHOULD | The spec's step table contradicts the plan's models | Columns of `autobuild/SPEC.md` set to the plan's, one line naming the owner's rule |
| O1 | SHOULD | Orchestrator: gate time | `typecheck`, `lint` and `check` become one check that runs the three side by side and fails when any fails, if they share no output; suites on the same database stay in turn |

## For the orchestrator (C1, C2)

- When an action prints attempt 2 with `model: sonnet`, that agent is started with `model: opus`,
  `effort: high`, everything else as printed (owner's rule of 22 December 2026: a step that failed once runs
  on Opus at high). It wins over `autobuild/ORCHESTRATOR.md`.
- No Fable: "the strongest model" in `autobuild/ORCHESTRATOR.md` means Opus at high in this run.

## Not applied

- C3 (leave `verify` out of `accept:run` in S07), C5 and C6 (keep a pass of a K suite or a folder and do not
  run it again), the half of C8 that keeps an old full run, C9 (merge S05 away): each makes a required check
  run less often than the spec and the rules say. The slow runs stay.
