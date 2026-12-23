# TS7CS09c · The reporting copy after a switch-over

**Needs TS6A and TS7A merged here, and main of 23 December 2026 with TS9A** (`node autobuild/steps/ts7c-checks.mjs ready main`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing). Built after TS7CS09a and **before TS7CS09b**. Track TS6B is not here yet: import nothing of it (`registry-write.ts`, `migrate-targets.ts`, `versions.ts`, `create.ts`, `hosts/`), and change none of the files it is moving or rewriting: `tools/db/databases.mjs`, `packages/db/src/migrate.ts`, `.github/**`, `tools/checks/ci-workflow.mjs`. The names below were read in main b97228fce and in this branch after TS7CS09a.

## Outcome

After a switch-over no read is served from a copy of the old primary as if it were current (Q31.34, Q31.36; finding F3 of the second bundle in autobuild/FINDINGS.md). `REPORTING_TENANT_DATABASE_URL` (`main`) and `REPORTING_TENANT_DATABASE_URL_<ID>` name a read replica of a tenant database. The replica of a lost primary stays in recovery, stops growing, and still lets `erp_client` in, because no fence reached it. Two things are missing today:
- **In a running process** the proof that a URL is a copy of its database (`identities`, packages/db/src/reporting.ts) is kept for ever. A database of the registry moves without a restart (TS7CS09a, TS7CS09b), so the old proof stands beside the new primary. Its log position is then compared with that of another cluster, where "caught up" means nothing: frozen data can be read with `asOf` now.
- **The switch** knows nothing of the variables, so an app that was redeployed still names the old copy. On a host that hides `pg_control_system()` from the role on both sides, the new process accepts it again (same user, same database name).

## Read

- autobuild/steps/TS7C-common.md; packages/db/src/reporting.ts (whole); packages/db/src/tenant-db.ts (`reportingStatement`, `tenantStatement`, `copyRouteOf`, `poolKeys`, `databaseKeyOf`); packages/db/test/reporting-identity.test.ts (whole)
- tools/standby/hosting.mjs (header, `checkTargets`, `prepareHosting`, the drivers), targets.json, after-switch.mjs (`afterEnv`); of switch.mjs only `planLines`, `reportOf`, `describe`, the call of `prepareHosting` and the stage `hosting`; tools/standby/test/fake-vercel.ts, tools/standby/test/targets.test.ts lines 1 to 80
- docs/RUNBOOK.md "Reporting copy"; packages/db/test/registry/fenced.slow.test.ts lines 1 to 120 (a sealed credential that is replaced); tools/standby/pg-local.mjs (`startCluster`); tools/db/replica.mjs (header: how a physical replica is made)

## Owns

- packages/db/src/reporting.ts; packages/db/src/tenant-db.ts, only `reportingStatement`, `rerunCause` and what they must answer for the rules below; packages/db/test/reporting-identity.test.ts (added cases); packages/db/test/registry/reporting-switched.slow.test.ts (new)
- tools/standby/targets.json, tools/standby/hosting.mjs, tools/standby/after-switch.mjs; tools/standby/switch.mjs, only the places named under "Read"; tools/standby/test/targets.test.ts, tools/standby/test/hosting.test.ts and tools/standby/test/fake-vercel.ts (added cases and routes)
- docs/DECISIONS.md (new lines at the end); autobuild/FINDINGS.md (the F3 line and TS7C-M3 marked "repaired in TS7CS09c")

## Interfaces

**The proof (`reporting.ts`).**
- It belongs to the database id, the copy's URL **and the address the database itself answered from** (host, port and name of the pool, the key tenant-db.ts keeps), and it is made again after 60 seconds, a refusal too. Both, because each covers what the other cannot: a swapped credential at once, a server exchanged behind the same address within a minute.
- **One check, one address.** The proof and the log position a copy is compared with come from the same address of the database itself. `tenantStatement` may move to the new side in the middle of a check (TS7CS09a): then the check proves again or ends as `error`; it never joins an old proof to a new position.
- **The weak proof** (neither side may read the cluster identifier) holds in a process only for the address of the database itself it was first made with. At another address the copy is refused as `error`.
- The state stays kept for 10 seconds as today: such a read says honestly up to when its data reaches (`asOf`). No statement more than today on the path of an ordinary request; a check of the copy costs one proof a minute more, within its 2 seconds. The fallback line, `not_configured`, the stand-in and `setReportingProbeForTests` stay as they are.

- **A copy that refuses the connection itself** (finding TS7C-M3: FATAL `42501` after a fence, `28P01` after a rotated password) is a reason to run the read on the database itself, as a copy that does not answer is today (`rerunCause`), and the copy's kept state becomes `error` at once. Only while connecting, before the statement ran on the copy; the copy's refusal still forgets no credential of the database itself.

**The switch.** A missing value must not mean "keeps what the host has" here, as it does for `optionalVariables`: what the host has is the danger.
- A target may have `copyVariables: string[]`; `client` and `worker` get `["REPORTING_TENANT_DATABASE_URL", "REPORTING_TENANT_DATABASE_URL_*"]`. Only the role `client` ever reads a copy, so `admin` and `worker-staff` get none. `checkTargets` checks the field as it does the others.
- The plain name is `main`; `_*` stands for the ids of the pairs **this run switches** (`databaseId`, else the pair's name with `-` written `_`; never `platform`), not for every id of the environment. `prepareHosting(…, { databaseIds })` gets them; TS7CS09b passes the registered pairs too. A database that is not switched keeps its copy.
- With `SWITCH_<TARGET>_<NAME>` set, the variable gets that value like any other (a copy of the new primary), with the same refusal of roles. Without it the variable is **cleared**: never a refusal, in neither mode, because a new primary seldom has a copy at that moment. The prepared target carries `cleared: string[]`; an optional worker without any value is left out as today, and its line names the variables too.
- `vercel`: before the redeploy the project's variables are listed (`GET /v10/projects/{id}/env`); an entry of a cleared name for production alone is deleted (`DELETE /v9/projects/{id}/env/{envId}`), one shared with other environments loses production (`PATCH`, same path). An empty value is not sent: nobody has seen Vercel accept one. No value of the answer is printed or kept.
- `manual` prints which names to unset; `local` gets them as empty strings; `afterEnv` gives them to the after-commands empty (empty counts as unset, `loadReportingUrls`).
- **Clearing never stops a switch.** A refused call is recorded for the target and named in the report ("unset <names> of client by hand, then redeploy").
- The plan, the stage `hosting` of the state file and the report (after a `--resume` too) say it by name: "client: REPORTING_TENANT_DATABASE_URL is cleared: it names a copy of the old primary; exports read the database itself until it names a copy of the new one". Names only, never a value.

## Tests

`reporting-identity.test.ts` (added, its way of answering the fixed statements): the database itself answers from another address: proven again, another cluster refused although the copy is in recovery and says "caught up"; the address changes between the proof and the position: never usable; the weak proof at a second address refused; after 60 seconds a proof and a refusal are made again (a clock of the module, no waiting); within them no second proof.
`reporting-switched.slow.test.ts`: private cluster A with a registry database `b` and a physical replica of A (`pg_basebackup`, as `replica.mjs` does it), cluster B with `b` migrated and a later row; one process with `REPORTING_TENANT_DATABASE_URL_B` on the replica: a reporting read runs there; A stopped (its replica was never fenced) and the credential replaced by B's: from the next check on the read gives B's row with `source: 'main'`, also when B's log position is behind the replica's (the case that serves frozen data today); the same after a fence of A; the variable changed to a replica of B is used again; a copy that refuses `CONNECT`, and one that refuses the password: the first read is answered from the database itself, no 503 or 500, no credential read again (TS7C-M3).
`targets.test.ts` and `hosting.test.ts` (added): the two targets of the committed file; cleared in both modes without a refusal; a value sets; only the ids of the run; plan, state file, report and `--resume`; malformed field; `afterEnv`; the stand-in: an entry of production, one shared with preview, none at all, a refused listing and a refused deletion (the switch goes on and names them); `manual`; a switch with exactly TS7A's variables gives the same `variables` as before; no value in any line. Existing cases that count Vercel's calls gain the listing and keep every other assertion.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/reporting-identity.test.ts packages/db/test/registry/reporting-switched.slow.test.ts:3 packages/db/test/reporting.test.ts packages/db/test/reporting-fallback.test.ts packages/db/test/reporting-cap.test.ts packages/server/test/isolation/reporting-copy.test.ts packages/db/test/registry/fenced.slow.test.ts tools/standby/test/targets.test.ts:25 tools/standby/test/hosting.test.ts tools/standby/test/switch.test.ts tools/standby/test/no-leak.test.ts tools/standby/test/no-leak.slow.test.ts tools/rehearse/test/standby.test.ts` prints ok
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`, and says that the slow case fails with today's reporting.ts (try it once)
- docs/DECISIONS.md has lines `- TS7CS09c: ...` for: the proof bound to the address of the database itself and to 60 seconds, the weak proof at a second address, a missing value clears instead of keeping, why clearing never stops a switch, how Vercel's variable is removed
- the report has the part `For TS7CS14:` with the lines of docs/RUNBOOK.md "Reporting copy" and "Switch to the standby (lost region)" that are no longer true

The gate also runs `pnpm kpi:k1 --gate`; you need not.

## Out of scope

The stage `registry` and registered pairs in the switch (TS7CS09b). Making a replica of the new primary, the documents (TS7CS14), a copy of a standby. Rule 14: no search.

## For the reviewer

Is there a moment at which a read is served from the old side's copy with an `asOf` later than its data? Can clearing stop a switch, or touch a variable of another name, database or environment? Main was merged just before this step: check in tenant-db.ts that a reporting read joined TS7CS09a's refetch rightly (a copy's pool is never refetched, a statement never runs twice, the copy's refusal forgets no credential).
