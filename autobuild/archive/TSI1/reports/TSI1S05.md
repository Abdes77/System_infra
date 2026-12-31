STATUS: DONE

# TSI1S05: Registering: the code's versions become rows

Built: `packages/server/src/automations/` (types, registry, hashes, the empty list of definitions), `packages/server-admin/src/automations/` (`store.ts`, `register.ts`, `part.ts`), and the part `automations` of the fleet tick before `health`. `AUTOMATION_DEFINITIONS` is empty, so the part does nothing in the product yet.

## Done when

1. **The five test files.** `node autobuild/steps/tsi1-checks.mjs tests` with the five paths of the brief: `94 tests passed in 5 files`, `tsi1 tests ok`.
2. **Bases, with the test's clock** (`register.test.ts`): a first base; a new base while the version in use is the code's, staff's, the improver's. Two builds in turns every 30 seconds, forward, back and forward again: no move while both live, then one move at most five minutes and one tick after the other ended, never back. Beyond the brief: 25 made-up orders of 20 ticks compared with a plain model of the rule; a build that ticks once an hour; a late tick; a clock that stands still or ran ahead; `freeze`.
3. **At once**: 20 parallel calls on connections of their own (not 20 processes), for a first base, a new base and the move: one version, one move, `rev` up by one. Also 20 writers without the row lock, and 20 moves with one `rev` (one wins).
4. **Bursts, returned bases, formats**: `burst_put_in_use` follows or stays; a base that is returned, refused or set aside never moves; a higher `format` with `upgrade`, without one, with null, refused content or a throw; the same content under a higher `format`; rolled back and deployed again (same rows, one move each time).
5. **A text staff wrote first**: one row of origin `staff`, `base` names it, the pointer follows; after `movePointer(..., byStaff: true)` it is set aside, stands in `returnedBases` of `platform_api.automation_state`, and 10 ticks do not move the pointer back.
6. **Split.** `tsi1-checks.mjs split packages/server-admin/test/automations/register.test.ts`: `39 tests passed in 1 files`, `tsi1 split ok`.
7. **Imports.** `pnpm check:imports`: `imports ok: 4561 files, 23060 imports`. `packages/automations` is unchanged and its entry in `.dependency-cruiser.cjs` is still empty.
8. **Static checks.** `tsi1-checks.mjs static`: typecheck, lint and check each `exit 0`.

Verify: exit 0 in 2459 s

This was the second full run (78,553 passed, 0 failed, 52 skipped or todo in files this step did not touch). The first ended with exit 1 after 2900 s, 14 failed tests in 3 files outside this step: `tools/db/prune-test-tenants.test.ts` (1), `packages/server/test/isolation/offline.test.ts` (1), `apps/client/test/page-data-settings.test.tsx` (12). The ones I read were test timeouts or a page not drawn in time. The three files passed alone directly afterwards (62 tests) and in the second run, with no code changed in between. The stamp file holds the second run only.

I also put 16 faults into `register.ts` and `store.ts`, one at a time. The tests found 15; the one they missed (`left.number === moved.base` left out) got a test, which now finds it.

Deviations:
- **Since when a base was seen** (rule 3): when another base is seen, the time is now, but never earlier than the stored one. A late tick or a slow clock therefore cannot make its base look older than the last change. A stored time more than five minutes ahead of now starts anew, else one wrong clock would stop all moves.
- **A lower `format`** (rule 5): a parent of origin `code` is passed over and the base comes into use directly. By rule 4 the pointer would leave that parent for the base in the next tick. A parent that is set aside is passed over too.
- **A higher `format`**: a carried-over version that is there already and was returned, refused or set aside counts as refused, so the base is used. A returned `previous` is not carried over: its copy would be a clean version. `previous` then names the version that was left.
- **`returnedBases` is compared by content hash alone**, as the kernel does. If the base's hash is in it and nothing can be carried over, the pointer stays.
- `registered` writes an audit row too, because the contract lists it among the events of a move; it does not count in `moved`. `upgrade_failed` carries a `code`: `no_upgrade`, `upgrade_threw`, `content_refused` or `version_returned`.
- A transaction waits at most 5 seconds for a locked row. The two seconds of the part are looked at between definitions, so such a wait can make the part longer than 2 seconds.
- `packages/server-admin/test/playbooks/work.test.ts`: its list of tick parts got `automations`, as the common rules allow.

Contract changed (additions; no name or signature of the contract differs):
- `movePointer(..., byStaff: true)` also sets a version aside when it is the base the last tick saw (`base_seen`). `automations.base` names a base only after five minutes; a put-back before that would have been undone by the tick.
- `baseSha256({ format, content })` in `hash.ts`, exported from `@erp/server`: `packages/server-admin` may not import `canonicalJson`.
- `registerBases` takes an optional `db`; `store.ts` also exports `getVersion`.

Skipped: none.

Existing code used: `canonicalJson`, `sha256Hex`, `checkContent`, `staffAudit`, `AUTO_AUDIT`, `fleetErrorCode`, the token reader of `packages/ads-signals/test`. No registry search: nothing generic to implement.

Frozen files changed: none.

For the reviewer:
- Left open: staff put back an older version of the code while the version they leave was written by staff and is brought as a base by a build whose tick was not the last one (two builds in turns), or that no tick has seen yet. That version is not set aside, and the pointer goes to it after five minutes. S10 could close it by comparing with its own `AUTOMATION_DEFINITIONS`.
- "Every tick saw the same base" is known only from ticks that ran. Two builds that both tick rarely and irregularly, each twice more than five minutes apart without the other between, do move the pointer in turn.
- While an admin app and a staff worker of different builds both keep ticking, the pointer never moves; each process still runs its own base.

For the documents:
- A definition that fails is logged as `automations: <key> not registered <code>`; the tick reports no error for it.
- A `previous` that was carried over has no `last_in_use_at`, because no move touched it. TSI3 must know this when it looks for the last version in use.
- After a roll-back of a deployment whose `upgrade` failed, the base comes into use, not staff's earlier version: the version in use came from code. Staff can put theirs back.
- `definitions.ts` may import types and `@erp/automations` only; the walk in `registry.test.ts` refuses anything else that runs. S08 must keep to that in `knowledge/automation.ts`.
