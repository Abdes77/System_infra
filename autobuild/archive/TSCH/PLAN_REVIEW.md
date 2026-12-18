# Plan review of track TSCH (17 December 2026)

Two rounds. No critic ran on Fable: the owner's rule of 9 December 2026 (`autobuild/CHAIN.md`,
"Fable reviews wait for the owner") puts every critic on Opus at high.

- **Round 1:** three critics.
  - Completeness and architecture: Opus at high.
  - Step design: Opus at high.
  - Model, effort and cost: Opus at high.
- **Round 2:** one critic on the changes of round 1, Opus at high.

The planner applied the findings; `node autobuild/ab.mjs validate` reports 0 errors and 0
warnings after each round. Decisions taken are at the end of `docs/DECISIONS.md` (lines starting
`- TSCH (plan`).

## Round 1

| # | Finding (one line) | Verdict |
| --- | --- | --- |
| A1 | `models` must not include fable, so retries never reach it | applied: `["haiku","sonnet","opus"]` |
| A2 | Role rights on `schedule_booking` (equal `task`'s, `when` included, no `fields`, no page or nav) need the independent look | applied: point 8 of TSCHS12 |
| A3 | TSCHS13 must not repair track code or tests; sonnet/medium; verify is inside accept:run; prove "no screen" | applied: wide protect list, failures recorded, diff check on apps and UI packages |
| A4 | TSCHS11 needs no own review; TSCHS12 spot-checks oracle and concurrency | applied |
| A5 | TSCHS06 sonnet/high, TSCHS02 sonnet/medium, TSCHS10 `skip_verify` | applied (TSCHS10 has a no-code-change check instead) |
| A6 | Drop the reuse boilerplate from TSCHS10–14; tighter Read lists for TSCHS09 and TSCHS14 | applied |
| A7 | SPEC.md step outline to match the plan | applied (table regenerated from plan.json; K1 and K4 rows updated) |
| B8 | `btree_gist` breaks the frozen client-role test; decide now | applied, with the fallback. A scratch database showed the migrator can install the extension but cannot revoke PUBLIC EXECUTE on its 188 functions. So there is no extension: `writeHold` locks the settings row, then runs an overlap query. A check proves no `372x` file creates an extension. The backup-restore and test:split runs asked for the extension path are not needed. |
| B9 | 3723 must carry the union of every planned source value | applied: eight values; recorded in DECISIONS and in `modules-cs.md` "Conflicts and risks" |
| B10 | The re-check must be an in-change overlap query with buffers; `maxPerDay` on the local day, Calendly counted; race tests | applied (TSCHS05) |
| B11 | Sweep rule 3 for confirmed holds only; young held holds untouched; moves skip, never abort; sync deletes before re-subscribing; 409 refused | applied (TSCHS08) |
| B12 | commandId with null `created_by` | applied: `nulls not distinct` index; `is not distinct from`; test through the system store |
| B13 | Concurrent connects; reuse the endpoint origin and `generateSigningSecret` | applied: lock and refusal in the final write, loser cleans up, test; `tenantOrigin` in `domain.ts` |
| B14 | Background writes must not make the admin's save CONFLICT | applied: `version` bumped only by bind and set; Calendly state in its own table |
| C15 | Connector labels also in `packages/i18n` en and ar-XB; dependency on the feature keys | applied: Owns and check; TSCHS06 depends on TSCHS04a |
| C16 | Feature keys in `contract.test.ts`; §6.2 count; schema re-export; protect other permission contract files by name; inbox delegation only | applied (TSCHS04a, TSCHS04b; DECISIONS and modules-cs lines) |
| C17 | Workspace deps of the new package | applied (TSCHS01 owns them; `pnpm install --frozen-lockfile` check; cruiser Read range 1–140) |
| C18 | Split TSCHS03, TSCHS04 and TSCHS07 | applied: TSCHS03a/03b, TSCHS04a/04b, TSCHS07a/07b, `depends_on` fixed |
| C19 | Restore kind of `schedule_settings` | applied as a split: `tenant.schedule_calendly` (3724, keep) holds the Calendly state; `schedule_settings` is restore; K1 counts three tenant tables |
| C20 | Protect earlier steps' tests in later steps | applied as listed |
| C21 | Measurement outputs owned by the steps that run the KPI tools | applied (Owns lines; TSCHS13 owns `docs/acceptance/suites.json`) |

## Round 2

| # | Finding (one line) | Verdict |
| --- | --- | --- |
| 1 | `contract.test.ts` checks the procedure table of ARCHITECTURE §10 | applied: TSCHS09 adds four rows (`schedule.settings`, `schedule.calendly`, `schedule`, `schedule.bookings`) |
| 2 | Walking skeleton of TSCHS07b: a slot id from `scheduleSlots` after the delivery is `schedule_slot_unavailable` | applied, plus a slot id taken before the delivery gives `schedule_slot_taken` |
| 3 | `writeHold` signature with `dayLimit`; a move excludes its own row; it returns refusals instead of throwing; move test; the sweep skips either refusal | applied (TSCHS05, TSCHS08) |
| 4 | Overlap compares buffered spans on both sides with the helper of `@erp/scheduling`; one-sided buffer test | applied |
| 5 | Fail closed without the settings row; lock and query as separate statements | applied |
| 6 | Repeated commandId on half-done books | applied: a held hold is finished with the same ids; a cancelled one answers the original refusal; tests |
| 7 | KS2 through the pool, with fixed settings | applied |
| 8 | Shared helpers `calendlyBoxOwner`, `openCalendlySigningKey`, `calendlyCallbackUrl` | applied (TSCHS07a provides them; TSCHS07b and TSCHS08 must use them) |
| 9 | Test support file instead of importing a `.test.ts` | applied: `calendly-support.ts` owned by TSCHS07a |
| 10 | Annotate Q37.32 and Q37.35 in SPEC; name Q37.35 in DECISIONS; proof of Q37.35 in TSCHS13 | applied |
| 11 | TSCHS12 item 2 names the Calendly row; settings and binding are read only after the signature | applied |
| 12 | Chain-session line on the source union; a check if a mechanism exists | applied. `autobuild/merge-checks/` holds reports only, so TSCHS03a adds `tools/checks/connector-call-sources.mjs` (in `pnpm check`, with a selftest fixture), and TSCHS14 writes the chain-session and DECISIONS lines. |

## Answered warnings

None remain. One was raised during round 2 ("TSCHS05 brief over 140 lines"); it was fixed by
condensing the test list to 135 lines.
