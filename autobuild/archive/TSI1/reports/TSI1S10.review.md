# TSI1S10 review

No changes needed. No file of the working tree was changed, so the builder's full run still covers this code. No frozen contract file changed. Nothing was copied from elsewhere (no new `THIRD_PARTY.md` row is due).

I did not see the work. I read the brief, the common rules, sections A, E and F of the contract, the whole diff, `register.ts` and `with-version.ts`, `memory.ts`, `choose.ts` and `content.ts` of the kernel, the gate and `audit.ts`; and for the second part `results-job.ts`, `retention.ts`, `queue-results.ts`, `totals.ts` and migration 4402 with the rules of TSI1S07.

## The brief's questions

- **Is each procedure held to the right permission?** Yes. The six reads name `automations.read`, the three writes `automations.manage`; `contract.test.ts` compares the whole map and that `STAFF_ROLES.support` holds neither. `procedures.test.ts` calls all nine as owner, as `support` (403 on all), as a custom role with only `automations.read` (reads pass, writes 403), and without a session (401), and counts that nothing was written. I also tried a custom role with only `automations.manage`: `list` 403, `write` 200.
- **Can staff without `automations.manage` change what a tenant's automation says another way?** No procedure outside `procedures/automations.ts` writes `platform.automations`, its versions, events or switches. The tick writes only what the code holds; tenant deletion removes the tenant's own switches; a restore keeps them.
- **Can a content pass that the kernel would refuse in a run?** No. `write` stores what `checkContent` returned (the declared parts only), with this build's definition; `putBack` asks format and `checkContent` again before the move. A text with NUL or half a surrogate pair is refused as `invisible`, so nothing reaches `jsonb` that it cannot hold. A member named `__proto__` is dropped by the input schema before the check; the stored content is the declared parts alone.
- **Can `putBack` bring back what was refused and never in use?** No. It takes `kept`, `returned` (with `confirm`), and `ready` only with `set_aside`. `set_aside` on a `ready` row is written in one place, `holdWaitingBases`, and only for the base of this build or the row `base_seen` names: both were deployed. `refused` stays `not_used_before` with or without the mark. A text staff wrote cannot reach any of these states in this track.
- **What does the audit row say and hide?** It says who, the procedure, target `automation:<key>` or `automations`, the input (reason cut at 200 characters, `tenantId` of a tenant switch) and the detail: `number` and `existed`; `from`, `to`, full reason; `scope`, `tenantId`, `freeze`, `base`. It hides `content` of `write` (`REDACTED_INPUT`, tested with a marker text). A refusal leaves no row (compared table by table in `refused`). The event of a switch never holds the tenant's id (tested over all events).
- **Can the emergency switch fail when it is needed?** Scope `all` and `automation` take no lock but the switch's own row: no version is read, a tick that holds the automation is not waited for (tested), a wrong `rev` answers `stale` and writes nothing, a missing row is made with `rev` 0, a row only the tick wrote is taken over with `rev` 0. Scope `tenant` waits for whoever holds the tenant's row, without a time limit of its own: that is rule 8 and what `trials.ts` does; named below for S14.
- **Who learns the name of a staff member?** Only holders of `automations.read`, through the six reads. The three writes answer ids and null names (tested). `staffNames` answers the email address where the name is blank (I saw `ada@staff.test` for a staff member without a name); that is how `templates.*` shows it too, so I left it.

## Tenant isolation in S07

Nothing to repair.

- `results-job.ts`: every statement names `tx.tenantId` and runs on `ctx.db`; the table is protected besides. An answer of `results` is looked up by the units that were handed in, so one for another unit, version, trial or figure is dropped; only a finite number reaches `value` and `raw`, the figure names come from the definition. The payload gives a key (compared only) and a day (checked by pattern). The totals go to the platform with `db.tenantId`.
- `retention.ts`: select and delete both name the tenant; the `ctid` list and the delete are one statement, so one snapshot, and the table is not partitioned. A row changed meanwhile is not deleted (its new place is not in the list).
- `queue-results.ts`: reads platform tables only, takes the tenant's own `database_id` from its row and sends ids only; closed tenants are left out.

## Seen and left as it is

- **Low, for S14:** a tenant switch waits while another transaction holds the tenant's row (a deletion or a restore under way). No time limit.
- **Low, for S14:** `putBack` over a version of the code reads contents in pages of 50 to find the row of `base_seen`, while it holds the automation's row. Fine for hundreds of versions; with thousands it takes seconds.
- **For TSI3:** the feature `automations.trials` decides which tenant takes part in a trial. Who may grant it should be held as tightly as `automations.manage`; today no trial exists, so it changes nothing a run says.
- `(detail ->> 'from')::int` in the read of events fails the whole page if a later track writes another kind of `from`. Every event of this track writes a number or nothing.
- The builder's deviations (a malformed key is `VALIDATION`; `other_format` for an automation this build lacks; `stale` judged first; the base of this build made a version during a put-back; `written` to `ready` for a waiting base that is set aside) are reasonable and tested. S14 records them.

## Commands

- `node autobuild/steps/tsi1-checks.mjs tests` with the four files of "Done when": `444 tests passed in 4 files`, `tsi1 tests ok`.
- `node autobuild/steps/tsi1-checks.mjs split packages/server-admin/test/automations/procedures.test.ts`: `53 tests passed in 1 files`, `tsi1 split ok`.
- `node autobuild/steps/tsi1-checks.mjs static`: typecheck, lint and check exit 0, `tsi1 static ok`.
- A probe test of my own (a reason with half a surrogate pair, `__proto__` and `constructor` as parts, a role with only `automations.manage`, a tenant id in capitals, a staff member without a name), run once in a database of its own and removed again.
- Not run, as `TSI1-common.md` says for reviewers: the full `pnpm verify`, `pnpm kpi:k2 --gate` and the folders marked (gate).
