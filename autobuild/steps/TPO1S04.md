# TPO1S04 · Switches, life spans and networks in the database (5800, 5805, 5806)

## Outcome

The platform keeps the switches of posting, when data must be gone, and which networks are set up. A tenant's process reaches each only
through one narrow function that never answers for another tenant.

## Read

- docs/design/part-58.md section 4 (5800, 5805), 7.8 "Life spans", section 9 cases 18 and 18b
- packages/db/migrations/platform/4300_experiments.sql (`experiment_switches`) and 4303_experiments_functions.sql (`experiment_off`, `experiment_index_put`: the tenant's row `for key share`, an unknown one raises); 4101 line 181 (a function only the client may call)
- docs/HOWTO.md: "Add a table that names a tenant outside schema tenant", "How to add a definer function", "How to change a frozen contract"
- packages/server-admin/src/restore/outside.ts; packages/server-admin/src/lifecycle/delete.ts lines 223 to 308 (`deleteTenant`) and packages/server-admin/src/tenant-lock.ts (the one lock order)

## Owns

- packages/db/migrations/platform/5800_post_switches.sql, 5805_post_expiries.sql, 5806_post_networks.sql; packages/db/src/{schema/platform,contract,platform-api}.ts; packages/db/test/post-platform.test.ts
- packages/server/test/isolation/world.ts: an entry in the fingerprint for each new table with a `tenant_id` (`post_switches`, `post_expiries`), **never `NOT_COMPARED`**: without it `whole()` throws and every isolation suite fails
- one entry each in: packages/db/test/client-role.extras.json, packages/db/test/contract/platform-api.test.ts, docs/contracts/tenancy.md, packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/client-functions.test.ts, packages/server-admin/src/restore/outside.ts, packages/server-admin/src/lifecycle/delete.ts, docs/THREAT_MODEL.md (rows `CF-TPO1-<n>`, as `CF-TS6C-1` to `-3`; the type `ThreatRow` in client-functions.test.ts names them too)
- `post_network_note` takes no id, so it also joins `ACROSS_TENANTS` in isolation-inputs/platform-api.ts with its reason, the pinned list in packages/server/test/isolation/platform-api.test.ts (after `intake_profiles_by_signature`), and gets a case of its own there: called as `erp_client` in a transaction that is rolled back, it writes `platform.post_networks` alone and changes nothing of B
- packages/server-admin/test/trials/lock-order.test.ts, 'a deletion that waits for the tenant holds no other row of it': one row each of `post_switches` and `post_expiries` planted (that case sees only tables that hold a row). After the deletion the same case also expects no row of this tenant in `post_switches` and `post_expiries`: a forgotten line in `delete.ts` fails nowhere else

## Do not change

- `packages/server/src/**` (the callers come later); any clause of the frozen contract but the three named below; 5804 (TPO1S04b).

## The contract (later steps are written against these names)

| Table | Columns | Function, for `erp_client` alone (`revoke … from public, erp_admin`) |
| --- | --- | --- |
| 5800 `post_switches` | `scope` primary key: `all`, `network:<one of the seven>`, `tenant:<id>`; `tenant_id`, `off`, `reason`, `set_by`, `at` | `post_switch(p_tenant uuid, p_network text) returns boolean`: true is **off** |
| 5805 `post_expiries` | key `(tenant_id, what)`, `what` in `comments`, `figures`, `renditions`; `due_at`, `rev bigint`, `put_at`, `looked_at` | `post_expiry_put(p_tenant uuid, p_what text, p_due timestamptz) returns void` |
| 5806 `post_networks` | `network` primary key (the seven), `configured`, `at` | `post_network_note(p_network text, p_configured boolean) returns void` |

- **Switch.** One boolean, never which one, why or who. **Null arguments and an unknown network answer true** (`experiment_off` lets a null kind
  skip its switch; do not copy that). The table's check has the closed list of the seven networks, so `network:facebok` is refused: it
  would switch nothing while staff believe it is off. A second check, as `experiment_switches_tenant_check` in 4300: `tenant:<id>` in lower case stands beside the same `tenant_id`, every other scope beside null. Staff's role writes the
  table directly, and a row of A that names B goes with B's deletion: A would post again.
- **Put.** `due_at` becomes the earlier of the two; `put_at` is `clock_timestamp()` evaluated in the `do update` (not `excluded`, not `now()`: a put that waited for the row's lock would store a time from before the wait).
  **`rev` never repeats, also after the entry was deleted**: a new row starts at the microseconds of `clock_timestamp()`, a put takes the greater of that and `rev + 1` (below 2^53). Starting at 1 again, a sweep that slept for minutes would delete the entry of a later put (TPO1S12 compares `rev`). An unknown `what`, a null or
  infinite time and an unknown tenant raise (`experiment_index_put`, not the silence of `ads_alarm_note`). `rev`, `put_at` and
  `looked_at` are additions to the design: without them a put that comes while the sweep reads is lost (TPO1S12) (DECISIONS line).
- **5806 is an addition to the spec**: staff's page says what is configured, and only the client's process knows it; the admin app has
  other variables (`connector-types.ts` says so). One boolean per network, no name of a variable (DECISIONS line).
- `RESTORE_OUTSIDE`: `post_switches`, `post_expiries`. The deletion of a tenant removes both **after** the tenant's own row, beside lines 291 to 300 and
  for their reason: `lockTenant` at its start (line 249) has waited for a put that was under way and holds off every later one, which then finds no tenant. Staff's role writes the tables directly.
- Your lines stay inside the transaction of `deleteTenant`: it can be undone whole and tried again (`SHELF_BUSY`, a busy shelf of import profiles).
- The three functions go into the frozen list, tenancy.md, the extras and the isolation inputs with swapped ids; the frozen test compares only
  the names in its list, so a forgotten one would pass. The record line for DECISIONS is made with `pnpm contract:record`.
- **One clause of the frozen test changes besides the list**: its case "each exists once" expects `erp_admin,erp_client` as `grantees` of every name but two
  (`signup_create_staff`, `branding_set`: `erp_admin`). These functions are for `erp_client` alone, so `grantees` gets a third answer, `erp_client`, for exactly their names. That is
  narrower, not looser. Name the clause in the record line and in both reports.
- **The third clause**: docs/contracts/tenancy.md 1.7 says that `erp_admin` may execute "every `platform_api` function". It becomes: every one except those granted to `erp_client` alone: the five `ads_manager_*` of migration 4101, and those section 3 marks so. Same record line.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S04.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S04.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S04.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S04: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. You examine frozen files: name `packages/db/test/contract/platform-api.test.ts` and `docs/contracts/tenancy.md` by full path in your report. Call each function as `erp_client` with nulls, another tenant's id and an unknown one.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S04.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- all combinations of the three scopes answer rightly, and null tenant, null network and `facebok` answer off; `tenant:<A>` with B's id, with null, in capitals, and `all` with a tenant are refused (23514)
- 10:00 then 12:00 stays 10:00, 12:00 then 10:00 becomes 10:00, twenty puts at once keep the earliest, and each raises `rev`
- put, the entry deleted, put: the second `rev` is greater, and the sweep's `where rev = <first>` with `put_at` moved back 6 minutes finds 0 rows; a put that waited for the row's lock stores a `put_at` from after the wait
- a put for a tenant that is being deleted leaves no row (the interleaving of `ads-pace.test.ts`, "deleted while it waits")
- `erp_client` gets 42501 for the four verbs on the tables, `erp_admin` for the three functions
- rows of scope `all` and `network:*` are written by tests only inside a transaction that is rolled back, as in `packages/db/test/experiments-functions.test.ts` ('each switch alone, all of them off, and on again'), since the whole test database shares them; only `tenant:<own test tenant>` may be committed
- the restore test knows the tables, and a deleted tenant leaves no row in them

## Out of scope

- Staff procedures and the cached reader (TPO1S10); the sweep (TPO1S12); costs (TPO1S04b).
