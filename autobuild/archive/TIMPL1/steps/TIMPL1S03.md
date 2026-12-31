# TIMPL1S03: Tables and functions

## Outcome

Platform migration 4030 makes the two tables and four definer functions; the typed wrappers, the isolation inputs and the two lines that let a workspace leave are in place. The platform half of the attack cases passes.

Track TIMPL1 builds the shelf of learned import profiles: a workspace offers how the columns of a file
map to fields, staff publish it as a profile that names no workspace, and any workspace may then read
it. The platform tables are shared between workspaces, so **nothing of one workspace's data may reach
another through them**. Nothing calls the functions until a later track (TIMPL). `docs/design/part-40-changes.md`
is "the design"; decisions L3 to L9 are its section 6.

## Read

- The design: L7, L9, the first half of section 7. `docs/HOWTO.md`: "How to add a definer function", "Add a migration".
- `packages/db/migrations/platform/3791_module_setting_presets.sql` (style), `0912_email_domain_add_lock.sql` (locking before counting), `0645_billing_races.sql` (an advisory lock).
- `packages/db/test/module-settings-tables.test.ts`; `packages/server/test/isolation-inputs/platform-api.ts` (the head, `billing_notice_sent`, `domain_list`).
- Never read these whole; search the anchor, read around it: `packages/db/src/platform-api.ts` (`const CODES`, `oauth_state_put`); `packages/db/src/contract.ts` (`export interface PlatformApi `, `export type PlatformErrorCode`); `packages/db/src/schema/platform.ts` (its last block); `packages/server/test/isolation/world.ts` (`schedule_hook_routes`, `ids.scheduleBookingId`, `export async function fingerprint`); `packages/server/test/isolation/client-functions.test.ts` (`portal_domain_due: at`, `builds no SQL`); `packages/server/test/isolation-inputs/types.ts` (its last member); `docs/THREAT_MODEL.md` (`| CF-8`); `docs/HOWTO.md` (`^## `); `docs/design/part-40-changes.md` (`^\*\*L`, `^## 7`).
- `packages/server/test/isolation/intake-profiles.test.ts` (S02: the cases this step turns green).

Two facts found by S02: `array_position` on an array of two dimensions raises PostgreSQL's own error, so check `array_ndims` in an earlier statement than the search for a null element. The race helper `meetAt` (`packages/server-admin/test/intake-profiles/support.ts`): read the note on it in `autobuild/reports/TIMPL1S02.review.md`.

## Build

1. **`packages/db/migrations/platform/4030_intake_profiles.sql`.** `platform.intake_profiles`: `id uuid primary key`, `name text not null` (1 to 80), `version int not null
   default 1`, `state` in `published, retired, withdrawn`, `signatures text[] not null` (1 to 20, each 64 hexadecimal characters), `body jsonb` (null exactly when `withdrawn`; `octet_length(body::text)` at
   most 65,536), `published_by uuid`, `published_at`, `updated_at`; a GIN index on `signatures` where published. No column, constraint, comment or key of it names a tenant or workspace (the gate greps the block).
   `platform.intake_profile_offers`: `id uuid primary key`, `tenant_id uuid not null references platform.tenants`, `offered_by uuid` (null only in a remembered withdrawal, see item 2), `offered_at`, `state` in `offered, published, rejected, withdrawn`,
   `signatures text[] not null` (as above; empty only in a remembered withdrawal), `body jsonb` (an object; null exactly when rejected or withdrawn, same size), `unfamiliar text[] not null default '{}'` (empty then too; at most 2,000, each 1 to 60 characters), `profile_id uuid`, `reviewed_by uuid`,
   `reviewed_at`, `reason` in `not_a_known_system, looks_like_data, duplicate, wrong_mapping`; index `(tenant_id, offered_at)`.
   The table checks hold the same limits as the function; a check over an array lets a null element pass unless it asks for it (`array_position(x, null) is null`), so ask.
2. **The four functions**, for `erp_client` and `erp_admin` by name, revoked from public:

```
platform_api.intake_profile_offer(p_tenant_id uuid, p_offer_id uuid, p_offered_by uuid, p_signatures text[], p_body jsonb, p_unfamiliar text[]) returns void
platform_api.intake_profile_offers_of(p_tenant_id uuid)
  returns table (id uuid, state text, offered_by uuid, offered_at timestamptz, reviewed_at timestamptz, reason text, profile_name text, body jsonb)
platform_api.intake_profile_withdraw(p_tenant_id uuid, p_offer_id uuid) returns void
platform_api.intake_profiles_by_signature(p_signatures text[]) returns table (id uuid, name text, version int, signatures text[], body jsonb)
```

   - `offer`: checks first and raises `INVALID_OFFER` itself, because a broken table check or `not null` would print the row (the text) in the error's detail. It is raised for: any null argument; a null element or more
     than one dimension in either array; signatures not 1 to 20, not `^[0-9a-f]{64}$`, or doubled; a body that is no object or whose `body::text` is over 65,536 bytes; more than 2,000 unfamiliar entries, or one that is empty or over 60 characters.
     The exception carries the code alone. Then it locks the tenant's row `for no key update`, **active** tenants only (else `TENANT_NOT_FOUND`); the same id again, whoever sends it: nothing, no error;
     50 open offers: `TOO_MANY_OFFERS`; then `insert ... on conflict (id) do nothing`, because the same id from two workspaces at once holds two different tenant locks and a 23505 would show the id.
   - `offers_of`: that tenant's rows (a closed one too), remembered withdrawals left out; `body` only while `offered`; newest first.
   - `by_signature`: published profiles that share a signature; most shared signatures first, then newest; at most 20. No time, no count.
   - `withdraw` (L9; a closed tenant too): the lock of item 3, the tenant's row `for no key update`, then the offer. It becomes `withdrawn`, `body` null, `unfamiliar` empty. If it stood behind a profile (published or retired): the profile stays only if an
     offer of **another tenant** in state `published` stands behind it with a body equal to the **profile's** body; else the profile becomes `withdrawn` with null `body`, and its other published offers go back to `offered` with
     `profile_id`, `reviewed_by` and `reviewed_at` null (their text is still there). Twice: nothing more. A null argument, an unknown tenant, or the id of another tenant's offer: nothing, no error.
   - A withdrawal that comes **before** its offer (the sender tries again after a failure): an id nobody has is kept as a row `withdrawn` without text, signatures or `offered_by`, so the later offer does nothing. At most 200 such rows a tenant, then `TOO_MANY_OFFERS`.
3. **The lock.** Withdrawing and publishing must not pass each other, and two withdrawals of one profile must not wait for each other in a ring. Take one transaction advisory lock
   first: a helper `platform.intake_profiles_lock()`, revoked from public, granted to `erp_admin` by name (S04 calls it first in `publish`, `reject`, `rename` and `retire`), refused to `erp_client`. As `client-functions.test.ts` wants of every
   function in schema `platform`, it (and any helper of a table check) is `security invoker` with exactly `set search_path = pg_catalog, platform, pg_temp`, owned by `erp_migrator`, and its body holds neither the word `execute` nor `format(`. `withdraw` is plpgsql and reads **after** the lock, in later statements, so it sees what the other
   transaction committed; one SQL statement would read a snapshot from before the wait. "In one statement" of L9 is one call for the caller. Write it as `Lock order:` in the report.
4. **Types.** Row interfaces, four methods in `PlatformApi` and the codes `TOO_MANY_OFFERS` and `INVALID_OFFER` in `packages/db/src/contract.ts`; the same two codes in the set `CODES` and the wrappers in `platform-api.ts`; the two tables in `packages/db/src/schema/platform.ts`. Other
   branches add to these files: **one added block in each**, at the end of its list (the codes stand in two lists).
5. **Leaving** (moved here from S05: the restore test reads the catalog and fails without its line, and closed test workspaces could not be pruned): in `deleteTenant` of
   `packages/server-admin/src/procedures/delete.ts`, just before the row of `platform.tenants`: `await tx.query('select platform.intake_profiles_lock()');` and directly after it
   `await tx.query('delete from platform.intake_profile_offers where tenant_id = $1::uuid', [tenantId]);`; and one line in
   `packages/server-admin/src/restore/outside.ts`: `'platform.intake_profile_offers': { treatment: 'keep', reason: 'a withdrawal must survive a restore, and offers record what the workspace agreed to share' },`. S05 proves both.
6. **Isolation wiring.** `packages/db/test/client-role.extras.json`: four lines `"EXECUTE on platform_api.intake_profile_..."` (this list is not frozen; the frozen
   `contract/client-role.allow.json` stays as it is). `isolation-inputs/types.ts` and `ids` of `world.ts` gain `intakeOfferId`. `isolation-inputs/platform-api.ts`: in `_offer` and `_withdraw` `p_offer_id` swaps `intakeOfferId` and `p_tenant_id` swaps `FOREIGN` only (B's own id acts for B by contract; say so in a comment, as at `billing_notice_sent`);
   `_offers_of` swaps `tenantId` and `FOREIGN`, with `trusted: ['tenantId']`; `intake_profiles_by_signature` in `ACROSS_TENANTS` with its reason. A `text[]` value is written as an array literal (`'{...}'`).
   `packages/server/test/isolation/platform-api.test.ts`: that name in the pinned key list and its own case (no id, name or count of a tenant). `client-functions.test.ts`: four names `at('CF-8')`.
   `world.ts`: one offer per tenant (`ids.intakeOfferId`) with the sentinel in its text where the Calendly route is planted, and `'platform.intake_profile_offers'` in `fingerprint()`. `docs/THREAT_MODEL.md`: one row `CF-8 (TIMPL1S03)` after the last `CF-8` row, in its form.
7. **`packages/db/test/intake-profiles-tables.test.ts`** (no sleeps; title starts and least counts are the gate's):
   `names no tenant:` 1 (from the catalog: no column, constraint, index or comment of `platform.intake_profiles` matches `tenant|workspace`, and it has no foreign key at all);
   `refused:` 5 (each limit at its edge and one beyond, by the function, and by the table check as `migrator`; 50 open and a withdrawn one frees a place; two offers at once at 49 open; the 201st remembered withdrawal);
   `same id:` 2 (the same offer twice; B offers A's id while A's insert is uncommitted: B waits, gets no error, A's row is unchanged);
   `withdrawn first:` 3 (withdraw, then offer: no text stands; the same with the offer still uncommitted when the withdrawal comes; the id of another tenant: nothing kept);
   `closed workspace:` 1 (`offer` refused; `offers_of` and `withdraw` work); `size:` 1 (`edgeBody(65536)` of S01 passes the format, the function and the table, one byte more fails in all three);
   `wrappers:` 2 (all four through `PlatformApi`; the three codes arrive as `PlatformApiError`). Also: 21 published profiles give 20.

If an attack case of S02 is itself wrong (a wrong SQL type, a wrong name), correct it without weakening what it proves, and list it under `Attack cases changed:` with the reason; else write `Attack cases changed: none`.

## Do not change

- `packages/intake` (another track's unmerged work): no change and no stand-in of it. If something is
  missing or wrong there, report `STATUS: BLOCKED` with the exact name.
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`). No frozen clause changes in
  this track; if one seems needed, stop and report `STATUS: BLOCKED`.
- The plan, the briefs, `autobuild/steps/` and every build tool.
- `packages/server/src`, `packages/server/test/intake`; the staff procedures and the permission (S04); `packages/server-admin/test/intake-profiles/attack.test.ts` stays red until S04.
- The tenant export (`PLATFORM_TABLES` in `export.ts`): offers are not in it (decision below).

## Decisions to write

- The two lines of leaving came here from S05, with the reason above. The listing in `client-role.extras.json` is additive; no frozen file changed.
- `offers_of` also gives `offered_by` (the workspace's own person), because `intake.profiles.list` of the design shows who offered.
- "The same body" of L9 is compared with the profile's body: that is whose text it holds. The lock, and why plpgsql.
- A withdrawal of an unknown id is remembered (200 a tenant), so `offered_by` may be null and `signatures` empty in that row alone; without it a retried offer would stand against the person's will.
- What remains of L9 against L7: an offer that goes back from `published` to `offered` by itself tells its workspace that another one withdrew. Also in the THREAT_MODEL row.
- One rule for the size (S01's). Error codes; `too_many` of the design is `TOO_MANY_OFFERS` here. Offers are not in the tenant export (what was sent stands in the project).
- The full verify of this step is red in the staff half of the attack cases only.

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat).
- An edited migration is refused where it ran before ("its file has changed since"). Only for **this container's own local** databases `erp_dev` and `erp_test` (test
  rows alone; never another server), builder and reviewer rebuild them with
  `node --input-type=module -e "import { psql } from './tools/db/lib.mjs'; for (const d of ['erp_dev', 'erp_test']) psql('drop database if exists ' + d + ' with (force)')"`
  `&& pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test`.
- Your gate, printed: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPL1S03').checks)console.log(c.cmd||c)"`.
  First run `node autobuild/steps/timpl1-checks.mjs static` (typecheck, lint and check side by side) and your own test files. Never two test runs at once: they share one database.
- Then the full run, once, in the background (17 to 30 minutes):
  `mkdir -p .tmp/timpl1 && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpl1/TIMPL1S03.log 2>&1 &`, and wait with
  `timeout 240 sh -c 'until tail -n 1 .tmp/timpl1/TIMPL1S03.log | grep -q "^exit "; do sleep 5; done'`, repeated. Right after it ends, before any other verify command (it empties
  the folder): `cp .tmp/verify/vitest.json .tmp/timpl1/TIMPL1S03-verify.json`. The gate reads that copy **and** the log. It must exit 1 only because of the red attack files this brief names. Report line: `Verify: red only in the attack cases`, alone on its line; also `Verify time: <s> s`.
  **Any change of code after the run began needs a new full run**, a comment or a format too: the gate compares the files' times with it. The report and `docs/` may still change.
- A failing test outside your work: run its file alone. If it passes, run the full verify again and note it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never skip, retry, loosen or raise a limit.
- A report line this brief names is **one line that starts at column 0** with the given words and goes on after the colon: no list sign, no bold, no line break; for example `Attack cases changed: none`.
- Decisions: lines at the end of `docs/DECISIONS.md` under `## Final build, track TIMPL1` (make the heading if it is not there), each `- TIMPL1S03: ...`. Change no line of another track.
- No commit, no push. Under `autobuild/` write only your report.

## For the reviewer

- You changed no code: do **not** run the full verify; the builder's run stands. Run the step's own checks (the gate, printed as above) and say so.
- You changed code, or a test: run the full verify as above when you are done, keep its log and JSON under the same names (they replace the builder's), and write `Verify after the review: <result>, <s> s` in your report. The gate fails without it.
- Confirm that `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing. List changed frozen files (none expected).

## Done when

- `pnpm db:migrate` applies 4030; `pnpm test packages/db` passes, with every title start of item 7.
- Cases 18, 20, 22, 25, 26 and 37 of the platform file pass; the K1 files with the new entries and `restore/outside.test.ts` pass.
- The full verify fails in `packages/server-admin/test/intake-profiles/attack.test.ts` and in no other file.
- The report has `Lock order:` and `Attack cases changed:`; the decisions are written; typecheck, lint, check pass.
