# TS6CS13 · Harden: isolation of the worker over the registry, and the seams (needs TS6A in main)

## Outcome

The rules of design part 30, section 5.3, hold when attacked from the outside, and the seams between TS6CS06 and TS6CS12
were read by one pair of eyes; what is wrong is repaired.

**Two cases**, added to `packages/server/test/isolation/registry-worker.test.ts` (`s6c-1:` to `s6c-3:` stand there, `s6c-4:` in
packages/server-admin/test/databases/capacity.test.ts, each written by the step that built the function; do not repeat them):

- `s6c-5:` no worker, staff worker or drain pass ever connects to a `restore` database, also when a variable names it, a sealed credential exists and its due pointers wait
- `s6c-6:` tenants A (database `main`) and B (its own dedicated database, asleep): B's pointers written while it slept run once each, as B, in B's database; A's run meanwhile; a schedule of B's database queues nothing for A

**The pass.** `git diff --stat $(node autobuild/steps/ts6c-checks.mjs base) -- packages apps tools`, then the product files one by one, and answer under
`Findings:`, one line each with file and line, or `none`:
a lane, timer or connection that outlives its database's place in the list; a tenant-visible delay longer than an hour; a database nobody
serves and nobody reports; a log line or error with an address or key; a new start-up condition for an app or worker; a loop over all
tenants per database; a second implementation of something the registry already does; what 300 dedicated databases cost one worker and the
platform (take `Load:` of TS6CS08; platform calls a minute); what still queries a sleeping database and how often (`feed-expire` must not, TS6CS09b); a transaction
cut short because its pool was pushed out (TS6CS07). Repair what is wrong, with a test. A fault in a definer function is repaired by a
new migration from `3024` on. Security findings that stay open go to `docs/security/findings.json` with the next free `F-<nn>`.

## Read

- autobuild/steps/TS6C-common.md (all of it); docs/design/part-30.md 5.3
- autobuild/reports/TS6CS06.review.md to TS6CS12.review.md, those that exist (what was found and what was left)
- the helpers at the top of packages/jobs/test/sleep.test.ts and its fixture (two scratch databases, the counting proxy); the header and first case of packages/server/test/isolation/hosting.test.ts

## Owns

- the two cases; repairs in the files this track owns, each named in the report; a new migration `3024` to `3029` if a function needs one
- docs/THREAT_MODEL.md: a new row if one is missing; docs/security/findings.json only for an open finding

## Do not change

- packages/db/test/contract/**, docs/contracts/**, applied migrations, tests of other tracks; no assertion of an earlier step is loosened

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS13` passes, and the tests of every package you repaired
- `node tools/checks/frozen.mjs --reviewed` exits 0
- the report has the common lines, `Findings:`, `K1 run:` (section 1 of the common file; 0 failed) and `Verify: exit 0`

The gate also runs `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`.

## Out of scope

- The 15-minute health pass and hourly loops of part 11; the backup role's own rights (by need it reads everything).

## For the reviewer

- You are the track's independent review of tenant isolation (docs/REQUIREMENTS.md section 12). Beside this step's diff, read as an attacker: the
  functions `database_tenants` (3022), `database_touch` (3020) and `dispatch_endpoint` (3023) with their grants; the path of the sealed
  `dispatch` credential in packages/db/src/registry.ts and queue.ts; the filter that keeps restored copies away from every queue. Repair faults with a
  test (a function through a new migration), and give the review report a line `Independent review:` naming the model and each of these with its verdict.
- Break each of the two rules in the code by hand (one line) and see its case go red; put the code back.
