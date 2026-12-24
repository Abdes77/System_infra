STATUS: DONE

# TADMS05c · Closed accounts: which are looked at, and what was seen

Built in lane 5: no `save` and no line about the full run; both are the orchestrator's (`/var/tmp/tadm-lanes/RULES.md`). The work is uncommitted.

## Done when

- **Both `db:migrate` commands twice without a change.** After 4126 was applied, `pnpm db:migrate` and `pnpm db:migrate --target test` twice each: `migrate: ok, 0 file(s) applied`. The file was applied three times in all: I changed it twice after applying it (the name of the view, then the order of locks) and undid it by hand first, in lane 5's `erp_dev` and `erp_test` only. The review changed it once more (its report has the exact change).
- **`packages/db/test/ads-closed-accounts.test.ts`** (40 tests, 56 since the review; scratch database, as `erp_client`):
  - watched: given back, forced, second account, deleted tenant, tenant closed by the real `billing_advance` (without `closed_at` one millisecond before day 30, with the tenant's on day 30). Not watched: an open account, also beside a closed one on another platform; `waiting`, `held`, no external id, ended.
  - `since` and `watch_from`: first look 5 days late, five zones, null and unknown zone. Parent, currency and zone filled when null, kept when set.
  - two workers get two slots, a third none; 100, 80, 50: 100, 100, 150 and one task with `count` 2; a failed reading keeps `new_minor` and `read_ok_at`; 47, 48 and 49 hours, and at most once a day; both ways to `ended_at` at their borders, "not usable" alone none.
  - `ads_slot_closed`: seven calls that must change nothing. `ads_closed_accounts()`: each null of point 25; `erp_client` gets 42501. Case M1-18.
  - 19 small faults put into the migration one at a time were each found by this file. That was before the last change, which only added a lock; removing that lock again makes the new test fail.
- `tadm-checks.mjs tests` on the three files of the plan: 682 passed, exit 0.
- `attacks --step TADMS05c`, `free`, `contract`: exit 0.
- `pnpm test packages/db`: 112 files, 3167 tests passed, exit 0. It ran twice whole, before and after the last change, green both times; the known red files did not fail here.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2591 cases, 0 failed; …)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.
- Besides: `packages/server-admin/test/export-delete` and `test/restore`: 148 passed, exit 0.
- `scope TADMS05c`: exit 0, run on this report before its last writing.

## Locks

The order is the tenant's row, the slot, its tasks. No function of 4126 locks more than one slot, so the order of ids cannot be broken here.

- `ads_watch_note` first locked the slot and then, through the foreign key of the task, the tenant's row. Against the new `deleteTenant` (tenant's row first) that is a deadlock. It now takes the tenant's row (`for key share`) before the slot.
- Tested against the new order with the deletion's statements written out in `ads-closed-accounts.test.ts`, for all three functions, because my lane has the old `deleteTenant`; and against the lane's real `deleteTenant`, each side first, in `export-delete.test.ts`. The real new `deleteTenant` is in the lane since; the review tests all three functions against it, each side first (`packages/server-admin/test/export-delete/ads-watch-races.test.ts`).
- With the **old** `deleteTenant` the new order of `ads_watch_note` could deadlock in a short window (slots locked, tenant's row not yet). So 4126 should not go in without the change of TADMS04.
- **`ads_look_end` of 4123 (TADMS05b) deadlocks with the new `deleteTenant`.** Shown in a scratch database: the deletion held the tenant's row, the look held a slot and asked for the row through `ads_task_put`; the look ended with 40P01. I did not change 4123; it has been mended there since. See the line for FINDINGS below.

## An account we closed that the platform goes on listing

`ads_look_note` clears `ended_at` of each listed account, so a look that ended by `close_ok_at` starts again after each daily look. **The rule stays right.** The account is due at once, gets one look, and ends again when that look is whole, not usable, with nothing running and no spending since. That is one look a day, no task, and new spending is seen the same day (tested over three days, then with spending). Two effects to know:

- TADO: such an account is back in `ads_closed_accounts()` between the daily look and its own look. One that had spent before (`new_minor` above 0) would raise the critical alert again each day for that time. The rule should look at `new_at` too, or wait an hour.
- Should the platform list it again only after days, `read_ok_at` is old until the next look, so "stale" can show for that time.

Rule 14: nothing generic to look for (which of our own slots are watched, sums and stamps over own tables). Used what exists: `ads_task_put`, PostgreSQL's own list of time zones, the pattern of 4121 to 4123, `platformApi`, `packages/db/test/dated/scratch.ts`, `managedCase`, the world and registry of the isolation suite.

Provides: the view `platform.ads_slots_watched` (`slot_id`, `tenant_closed_at`, `since`; no app role may read it), the types `AdsWatch`, `AdsWatchSeen` and `AdsClosedAccount` of `packages/db/src/contract.ts`, and four methods of `platformApi()`, instants as ISO text:
- `ads_watch_next(platform, now): Promise<AdsWatch | null>`; refuses an unknown platform
- `ads_watch_note(slotId, now, seen: AdsWatchSeen): Promise<void>`; `seen.ok` true needs `newDays` and `running`
- `ads_slot_closed(platform, tenantId, externalId, now): Promise<boolean>`
- `ads_closed_accounts(): Promise<AdsClosedAccount[]>`, `erp_admin` only

For later steps:
- TADMS24b: pass null for `running` when the list did not come whole, and for `newDays` when there are no figures. Days that are passed count even when `ok` is false. The database does not check that a day is after closing.
- TADMS24b: when a closing was accepted and spending is seen afterwards, the look ends by `close_ok_at` only after another accepted closing. Send it again when the account is still usable.
- TADMS23b: `deleteTenant` writes `closed_at = now()` where it is null. For a tenant that billing closed days before, `since` then moves forward, and days that no look had read are never read. `coalesce(closed_at, <tenants.closed_at>, now())` would mend it.
- TADMS23b: staff who bring a closed tenant back by hand after 30 days must clear `closed_at` of its slot, or the job goes on removing its campaigns.
- `new_days` keeps the newest 400 days with spending (since the review; before it, a note was refused for good after about 650). Older days stay in `new_minor` and are not counted again.
- TADMS24b: a currency, zone, parent, cap or number that a slot cannot have refuses the whole note, also where the slot has a value already: pass null for what the platform answered in another form.

Deviations:
- The view is called `ads_slots_watched`: the check `free` takes only names that begin so.
- A due time more than 21 hours ahead counts as due. No look sets one further than 20 hours, so a call with a false time cannot put an account off for good.
- `close_ok_at` moves to a later accepted closing only when spending was seen after the first; otherwise such a look could never end by it.
- A stored `tenant_billing.state` `closed` beside a tenant whose status is `active` counts only while `platform_api.billing_state` computes the same (since the review): else it is the old copy of a tenant that staff just brought back.
- `since` has a fifth member, `taken_at`, for a closed tenant with no instant of its closing anywhere and before the first look; point 25 says that `since` is never null.
- `ads_slot_closed` for a tenant that was closed earlier sets that earlier instant, as the time of grace does, so that the days in between are read.
- Days with 0 are not stored: an account that is watched for years would otherwise fill the 16 KiB of `new_days`.
- `ads_watch_note` ends every open `close_by_hand` of the account, whichever tenant it names: the slot may have lost its tenant since.
- A whole reading without days or without a number of campaigns is refused.
- Size: about 1,640 lines instead of 770 (migration 329, its test 845; the review added about 450, nearly all tests). No clean cut: one frozen migration file, and each function needs its isolation case.
- `world.ts` did not have to change.

Also changed: `packages/server-admin/test/export-delete/export-delete.test.ts` (one test: the look beside the real deletion), `packages/server-admin/test/export-delete/ads-watch-races.test.ts` (new, by the review: the three functions beside the real deletion), `packages/server/test/isolation-inputs/definer-functions.ts` (the entry of `ads_closed_accounts`, which the suite asks for every function only `erp_admin` may call). `autobuild/kpi.json` was written by `pnpm kpi:k1`.

Skipped: none.

Lines for docs/DECISIONS.md:
- TADMS05c: the functions for closed accounts have a file of their own, `platform/4126_ads_closed_accounts.sql`, so that no step is twice the size it should be (`autobuild/steps/TADM-contract.md` section 5). `ads_watch_next` answers an account id the caller did not give, against the sentence of Q41.1202, because the platform's job has nobody else to ask; it never answers a tenant or an open account.
- TADMS05c: `ads_watch_next` treats a due time more than 21 hours ahead as due: no look sets one further than 20 hours, and a call with a false time would otherwise hide a closed account.
- TADMS05c: `ads_watch_note` keeps the first accepted closing (`close_ok_at`) and takes a later one only when spending was seen after it; days with 0 are not stored; when the look ends, every open `close_by_hand` about the account ends, whichever tenant it names.
- TADMS05c: `ads_slot_closed` closes the account of a tenant that was closed before since that closing, not since the call.
- TADMS05c: lock order of managed advertising: the tenant's row, its slots by id, its tasks. A function that writes a task for a tenant while it holds a slot locks the tenant's row (`for key share`) first.

Lines for autobuild/FINDINGS.md:
- TADM-F14 (repaired in 4123 before TADMS05b was joined): `platform_api.ads_look_end` (4123, TADMS05b) can deadlock with `deleteTenant` as mended in TADMS04 (tenant's row `for update`, then its slots): the look holds the slots and `ads_task_put` then needs a key share lock on the tenant's row. Shown on 24 December 2026 in a scratch database of lane 5: the look ended with 40P01. PostgreSQL ends one of the two; it can also be the deletion. Repair: lock the rows of the tenants concerned `for key share`, in the order of their ids, before the slots.

Verify: exit 0 in 1474 s (1577 test files, 60250 tests)
