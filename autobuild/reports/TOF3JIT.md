# TOF3JIT: statements are not compiled (`jit`) on our databases

STATUS: DONE

Asked for by the chain after TOF3S11 had found why a press on an offer took 1 to 5 seconds now and then: PostgreSQL expected a hundred thousand rows of the statement that notes the token meter, where there is one, and compiled it first, while the company's rows were locked. Not a step of the plan; it rides with TOF3.

## What was built

- `6192_no_jit.sql`, the same file for platform and tenant databases: `jit` off as a setting of the database, and the migrator keeps what it had. Additive, can run twice.
- Scratch databases of the tests take the settings of their template, as they take its privileges (`createFromScratchTemplate`), so they are what the migrations make.
- `packages/db/test/security/no-jit.test.ts`.

## Where the setting lives, and why not on the roles

| Way | Why (not) |
|---|---|
| `alter role erp_client set ...` in a migration | The migrator may change no role but itself |
| In `db:setup` and where `db:create` makes roles | Misses the hosted databases that are there, whose roles were made by hand |
| On the function | A function here may carry no setting but its search path (CF-1, left as strict as it is) |
| Sent by the servers when they connect | The hosted pooler does not document that it takes it |
| **On the database** | The migrator may where it owns the database: every local one, every one `db:create` makes, standbys through their own migration run. A later login role has it too |

**What differs from the order:** it asked for the servers' roles only. The setting of a database also reaches the role of the nightly copy and the one of the catalogue import; neither runs a statement that gains from compiling (they copy rows, or call three functions); nor do a standby's replication role and the host's owner role. The migrator is left out, as asked.

**The hosted main databases:** another role owns them (`docs/HUMAN_TODO.md` item 3.1), so there the file changes nothing (`db:migrate` prints no warning of the database), the release goes on, and the owner role says one statement, as for `TEMP` since migration 0095. It stands in item 3.1, and in the runbook with check, repair, "after a restore" and the way back. Not tried on a hosted database.

**What the host documents** (read on 2 January 2027): https://neon.com/docs/reference/compatibility lists the values it sets itself, and `jit` is not among them, so its own default is not documented; PostgreSQL's is `on`. It allows parameters of the context `user` for a session, a database or a role (`jit` is one, seen in `pg_settings`), and shows `ALTER DATABASE ... SET`. https://neon.com/docs/connect/connection-pooling: a role's setting counts for new connections behind the pooler, open ones keep the old value; it names no list of settings a connection may ask for.

## Proof

**The slow statement** (`platform.meter_note` for one company, `erp_test`, twice 8 calls each, every one rolled back). Whether PostgreSQL misjudges it depends on its statistics of the moment; today it did not (5 to 9 ms either way). So it was made to expect an expensive statement (the three cost limits at 0):

| | Time |
|---|---|
| `jit` on | 678 to 777 ms |
| `jit` off | 5 to 7 ms |

In TOF3S11, with the statistics that misjudged it, about one call in eight took 1 to 3 s; with `jit` off none in 18 runs.

**Heavy reads**, one company with 1,000,000 records, 600,000 files and 300,000 test units, as `erp_client`; median of 7 after one that does not count, in ms:

| Read | Compiled when on | On | Off |
|---|---|---|---|
| Grouped total over 1,000,000 | yes | 447 | 449 |
| The same without parallel workers | yes | 1,048 | 986 |
| Twelve sums per row over 1,000,000, without parallel workers | yes | 3,000 | 2,901 |
| All 1,000,000 in order, as an export reads | yes | 4,130 | 4,154 |
| By month and owner over 1,000,000 | no | 220 | 219 |
| Search in 1,000,000 | no | 207 | 205 |
| Sorted list, first 50 of 250,000 | no | 167 | 166 |
| One page of 5,000 | no | 12 | 12 |
| Bytes of 600,000 files | no | 41 | 41 |
| 300,000 test units, grouped | no | 35 | 35 |

None is slower by more than 0.6 %. These are statements of the same shape written for the measurement, not the app's own; the app's lists, totals, exports, and the upkeep and checks of stored counts switch `jit` off in their own transaction already (`readSettings`, since K3), so nothing changes for them.

## Checks

- The new test; `packages/db/test/security`, CF-1 (unchanged), the stored counts, both files on totals, the offer after the end, the isolation probe: 28 files, 852 tests.
- The two cases that prove a statement is never compiled switch `jit` on for themselves first, so the new setting does not make them empty.
- After the review: two tests of the isolation check compared the role settings of the whole server, where scratch databases of other files now come and go with theirs. They compare those of the databases under test and of the server. Both pass beside a loop that makes and drops such databases, which before turned both red in the review and one of them here.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0. Whole run: TOF3's closing run.

## For the release

`6192` runs with the other migrations. Open connections keep what they had until they close, those of the pooler too. Nothing in the code waits for it.
