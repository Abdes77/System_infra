# Review of TS7AS11b

Three defects found and fixed, one missing test added. No stub, weakened test, secret or duplicate implementation found. No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`: none in the step's diff, none in mine). No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

Verify: exit 0 in 745 s

(One full `pnpm verify` after `prune-test-tenants.mjs --all`, with every change below in place; output in `.tmp/verify.log`: 962 files, 33,875 tests passed, 30 skipped. After it only the slow folder was run again and this report written. No red test outside the track, so no `TS7A-F` finding.)

This review ran on Fable 5.2 (`claude-fable-5-2`), not on Opus as the brief's orchestrator note expected.

## Problems found

1. **Serious, fixed: a wrong source could still fill a standby from another server (item 4).**
   - The step proves the source by looking for the new subscription's slot in the primary's database. That holds only when no slot of that name was there before.
   - A rebuild whose old subscription could not reach its primary leaves the slot there. `standby:init` drops such a slot through `STANDBY_SOURCE_URLS`. An entry that reaches another server finds no slot there and reports it gone, so the old slot passed for the new one.
   - Shown before the fix on three clusters: the subscription was made against the third cluster and enabled (`subscription erp_standby_main created, copying`). That cluster was empty, so no rows moved in the run; with a migrated database there, its tenants would have been copied.
   - Fix (`tools/standby/setup.mjs`, `createSubscription`): no subscription is made while the primary holds a slot of its name; the refusal names `STANDBY_SOURCE_URLS`.
   - Test: `order.slow.test.ts`, "a source on another server copies nothing either, although the primary holds a slot of that name (review)". It failed before the fix.
2. **Low, fixed: a `SWITCH_` value could name a fenced-in role in a form the check did not read (item 6).** The check matched the role as the URL writes it. The driver decodes the name and lets a `user` of the query replace it, so `erp%5Fmigrator` or `?user=erp_backup` was accepted for a hosting project.
   - Fix (`tools/standby/hosting.mjs`, `privilegedRole`): the value is read as the driver reads it.
   - Test: `hosting.test.ts`, "reads the role as the driver does … (review)". Not run without the fix; the old pattern cannot match these forms.
3. **Low, fixed: `standby:switch --state <URL>` printed the URL (KSB5).** The state path is repeated in every line about the state file. A URL pasted there showed its role, host and password whenever the password is not one the environment holds; the step's own case passed only because its password was.
   - Fix (`tools/standby/switch.mjs`): a `--state` value with `://` is refused without being repeated.
   - Test: `no-leak.test.ts`, "standby:switch repeats no URL given as --state … (review)". A probe before the fix printed the password.
4. **Missing test, added: nothing proved that an unsafe role stops the opening.** The positive case existed (the roles pass after a switch). The refusal is what protects tenants on a second host whose roles were made by hand.
   - Test: `order.slow.test.ts`, "does not open a standby whose application role could see across tenants (review)": `bypassrls`, `superuser`, `owns-tenant-table` and `platform-privilege` each refuse, the standby stays role `standby` and still answers `42501`.
   - With the check taken out of `open`, the test fails (tried, then restored).

`docs/DECISIONS.md` has three new lines at its end, one for each fix.

## Left as it is

- **`standby:resume` enables a subscription as it finds it.** An init killed between making the subscription and looking for its slot leaves one that is not proven. This is from reading the code. The DECISIONS line says to go on with `standby:init --rebuild`.
- **Values that are no secret of the environment are repeated by `packages/db` messages** (`unknown target "<value>"`, `--storage takes 1 or 2, not <value>`), in `pnpm seed` and in `pnpm standby:migrate` without a standby. `packages/db` is outside the step; a probe showed no other command repeating such a value.
- **A resumed switch trusts that the variables are those of its start.** The state file records names, not which database is which. Swapping the variables between a stop and `--resume` is the same class of limit as the one the TS7AS11a review wrote down.

## Checked, no change needed

- **Brief items 1 to 6:** each is fixed with a test or has its DECISIONS line. The slow cases the brief asks for are there, each with an unchanged snapshot of the refused side.
- **Tests are honest.** The new slow tests run the real commands on a real pair. No assertion of an earlier test was changed or removed in the step's diff.
- **KSB5:** `no-leak.test.ts` runs every command the brief lists as the command line runs it; `no-leak.slow.test.ts` puts the marker in as the real passwords and searches output, state file, KPI rows and the comments.
- **`docs/THREAT_MODEL.md`:** the section has the asset, the fence, split brain, lost data and the residual risks, and its claims match the code. `git diff --numstat HEAD -- docs` shows 3 added, 0 removed.
- **Scope:** nothing outside "Owns" changed in the step or in this review; `packages/**` is untouched by both.

## Isolation, sign-in and permissions (steps TS7AS03, TS7AS06, TS7AS08, TS7AS11a, TS7AS11b)

Read as the code is now: `tools/standby/roles.mjs`, `fence.mjs`, `setup.mjs`, `switch.mjs`, the rest of `tools/standby`, and `git diff 79663d67 HEAD -- packages`. Findings 1 and 4 above belong here; nothing else needed a change.

- **Roles.**
  - `ROLE_REQUIREMENTS` is design 2.3 and no more; the tool creates no role.
  - `standby:check` names every missing attribute and a database `erp_migrator` does not own, on both sides.
  - `erp_replicator` gets `EXECUTE` on `standby.beat()` on the primary only, and loses it on a standby and on a cleaned old primary.
- **Fence.**
  - One implementation (`fenceDatabase`), used by init, the switch and the cleanup.
  - It revokes `CONNECT` from `public` and every other holder, and rolls back when an application role keeps a way in. So it fails closed where the revoke changes nothing.
  - Open connections are ended, and once more before the final beat.
  - A standby is fenced from init until the opening.
- **Opening.**
  - One transaction: no subscription left, the grant, role `primary`, the `assertSafeDbRole` checks for `erp_client` and `erp_admin`, and proof that both may connect. Any failure rolls it back (finding 4 now proves it).
  - A planned opening looks at the old primary's fence again.
  - A resume cannot skip the fence or the final beat.
- **Wrong addresses.** Init, migrate, sync and cleanup each prove that their two URLs of a side reach one database, and refuse a database that is not this pair's standby before changing it. After finding 1 the source is proven on every path of init.
- **`packages/db/src/role-safety.ts`.** For the connection's own role the query is the one from before (`coalesce(null, current_user)`); `packages/db/test/role-safety` is unchanged and passes.
- **503 mapping** (`connection-failure.ts`, `tenant-db.ts`, `platform-api.ts`).
  - Only connection failures map; `42501` and `28000` only with severity `FATAL`.
  - Both transaction helpers of the request path mark an error once `begin` succeeded, and there is no third one.
  - The answer carries no host, URL or driver text.
- **Sign-in** (`packages/server/src/auth/unavailable.ts`, both instances).
  - The wrapper only turns an answer into a thrown 503. It never turns a failure into a success, and never acts after a write or a started transaction.
  - A session that could not be read is a 503, not "signed out".
- **Tenant isolation inside a database** does not change. The standby gets its tables, row security and grants from its own migrations, and a part made by `syncParts` takes the primary part's row security and policies.

## Commands run

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0, 0, 0.
- `pnpm test tools/standby tools/seed`: 18 files, 318 tests passed before my changes; the changed fast files passed afterwards, and the full verify covers all of them.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test`: 23 files, 357 tests passed, 47.7 s wall time. `.tmp/standby` is empty and `pgrep -fa '[.]tmp/standby/'` prints nothing.
- `pnpm rehearse:standby --gate`: exit 0; KSB1 0 s, KSB2 0.7 s, KSB3 0.2 s, no acknowledged write lost. It rewrote `autobuild/kpi.json`.
- `no-leak.test.ts` in the full verify: 88 tests, 0.30 s (`.tmp/verify/vitest.json`).

## For TS7AS12 and TS7AS13

- **TS7AS12:** the slow folder now takes about 47 s (the builder's report says 41 s).
- **TS7AS13, runbook:** a refusal of `standby:init` that names a slot the primary still holds means the pair's entry of `STANDBY_SOURCE_URLS` reaches another server; correct it and run `standby:init --rebuild`. After any init that stopped, go on with `--rebuild`, not with `standby:resume`.

## Files changed

- `tools/standby/setup.mjs`, `tools/standby/hosting.mjs`, `tools/standby/switch.mjs`
- `tools/standby/test/order.slow.test.ts`, `tools/standby/test/hosting.test.ts`, `tools/standby/test/no-leak.test.ts`
- `docs/DECISIONS.md` (three lines at the end)
- `autobuild/kpi.json` (by the rehearsal)
