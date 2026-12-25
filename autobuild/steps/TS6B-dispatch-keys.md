# TS6B-dispatch-keys · A key ring of its own for the queue's credential

**This is no step of autobuild/plan.json yet.** It waits for track TS6C (pull request 220) in `main`; autobuild/steps/ORCHESTRATOR_NOTES.md, "The key ring of `dispatch`", says when and how it becomes step TS6BS14c, with this text as its brief. Read on 25 December 2026 in 220's head 8cbf1905f and this branch at 3c9b4882b; no code was run. Where the merged code differs, the code wins and the difference goes under "Deviations".

## Outcome

Today one key ring, `DATABASE_SECRET_KEYS`, opens the sealed credential of every role. Since platform migration 3023 (`platform_api.dispatch_endpoint`, granted to `erp_client` and `erp_admin`, because the workers read it so) every process of the client or admin role that holds the ring can open the credential of `erp_dispatch`: code inside the portal, client or staff API would be the queue's role on every database that has such a row, see every tenant's job pointers and add jobs, those that run as the admin role among them (finding TS6C-L2-1, threat-model row CF-TS6C-3, orders 606 and 615). After this step it cannot: `dispatch` is sealed under a second ring that only the workers and the operator hold.

1. **The ring.** `DATABASE_DISPATCH_SECRET_KEYS`, the same form as `DATABASE_SECRET_KEYS` (`<kid>:<base64 of 32 bytes>`, comma-separated, the first seals, all open). One place says which ring belongs to a role (packages/db/src/seal.ts: `dispatch` has its own, every other role the old one); every reader and writer asks that place. `parseKeyRing` stays the only parser. A key that stands in both rings makes the second one worthless: the commands refuse it with a fixed sentence that names both variables and no key, and the reader counts it as a ring that opens nothing.
2. **The reader** (`credentialOf`, `ringDigest`, `openedKey`, `dispatchCredentialOpens` in packages/db/src/registry.ts). A `dispatch` credential opens with its own ring only, **never** with `DATABASE_SECRET_KEYS`, not as a fallback either. The cache key holds the digest of the ring that was used.
3. **A missing ring never stops a process.** Unset, blank or malformed: the API processes and the workers start as before, the databases the environment names (`DISPATCH_TENANT_DATABASE_URL`, `_<ID>`) are served as before, and the registry databases whose `dispatch` credential cannot be opened are left out of the queue. That is said plainly, once per process and not per pass: one line that names the variable, the ids and what it means, in the form of `db.credential_unusable` with a code of its own (`NO_KEY_RING`, beside `BAD_KEY_RING`). With no registry database that has such a row, nothing is said. `BAD_KEY_RING` of one ring never blocks the other.
4. **Who gets it.** The two workers (apps/worker, apps/admin/server/worker.ts) and the operator's machine. The client, portal and staff API projects, CI and the copy job never. `drainOnce` (packages/jobs/src/drain.ts), the pass the client and staff APIs run while no worker is alive, therefore serves only what a `DISPATCH_TENANT_DATABASE_URL_<ID>` of its project names. **Say this consequence in the report and in the runbook**: while the workers are not hosted, a hosted database that only the registry knows has no background work, whatever is sealed, until its variable is set. Look whether the readiness facts (packages/server/src/health/facts.ts) or the hosted-project checks (tools/checks/deploy-build.mjs) already refuse a variable a project must not have; if so, add this one there; build no new check for it otherwise.
5. **The commands** (packages/db/src/registry-write.ts, tools/db/databases.mjs, packages/db/src/create.ts, tools/db/create.mjs).
   - `set-credential --role dispatch` seals under the new ring and refuses without it ("DATABASE_DISPATCH_SECRET_KEYS is not set"); every other role needs only the old one.
   - `reseal` seals each row under the first key of its role's ring, in one transaction or not at all. A `dispatch` row that opens only with the old ring (sealed before this step) moves to the new one, and the counts say so; this is the only place that opens such a row with the old ring. Without the new ring it refuses when a `dispatch` row exists, names the variable, and changes nothing.
   - `pnpm db:create` seals `dispatch` under the new ring. Without it the creation goes on, leaves that one credential out, and says in one line that the database has no background work until it is stored. If TS6BS14b left the credential out for hosted servers (point C23), that exception goes out here.
   - Both rings' keys are among the secrets each command scrubs (tools/db/databases.mjs `secrets`, tools/db/create.mjs, tools/standby/secrets.mjs `KEY_RING`); `CARRIED` in packages/db/src/migrate-targets.ts takes the new variable where the old one is carried and the command seals or reseals, and nowhere else.
6. **Rotation.** Each ring rotates alone, in the order of RUNBOOK "Rotate DATABASE_SECRET_KEYS": the new key first in every place that holds the ring, then `reseal`, then the old key out.
7. **Texts.** `.env.example`: the variable, empty, with its comment (the two workers and the operator's machine; never the client, portal or staff project; what an empty one means), and the comment of `DATABASE_SECRET_KEYS` says "every role but `dispatch`". docs/ARCHITECTURE.md, the part on the sealed dispatch credential and the list of variables; docs/HOWTO.md "Register a database and its credentials"; docs/RUNBOOK.md: the rotation of both rings, and that a leak of `DATABASE_SECRET_KEYS` no longer opens `dispatch`; docs/THREAT_MODEL.md: the row CF-TS6C-3 (what is gained with the client's environment is now nothing; what remains: a worker's environment). Lines of other tracks are not rewritten: an added line beside each says what holds now. autobuild/FINDINGS.md is the orchestrator's: `For FINDINGS:` in the report closes TS6C-L2-1 with the red test's title.

## The red test first

Write it before any other change, run it on the unchanged code, and put its failing line into the report:

- packages/db/test/registry/dispatch.test.ts, "dispatch-own-ring: a process that holds DATABASE_SECRET_KEYS only cannot open a dispatch credential": a registered database with a `dispatch` credential stored by the operator's command (`setCredential`); an environment of the client role with `DATABASE_SECRET_KEYS` and without the new variable; `databaseUrl(id, 'dispatch', env)` rejects, `dispatchCredentialOpens(id, env)` is false, `queueDatabases({ env })` does not name it, and the same as role `admin`. `databaseUrl(id, 'client', env)` still answers. Today the URL comes back.

Then, each failing before its part is built: the worker's environment with both rings opens it and claims a job ("dispatch-sealed", adapted to the new ring); a row sealed under the old ring does not open, and `reseal` moves it; `reseal` without the new ring changes no row; a key in both rings is refused; `set-credential --role dispatch` without the ring; the start of both APIs and both workers without the ring, with one line; a creation without the ring; the no-leak cases (packages/db/test/registry/no-leak.test.ts, no-leak-commands.slow.test.ts) with keys of the new ring.

Existing cases that seal `dispatch` under `DATABASE_SECRET_KEYS` (dispatch.test.ts, packages/jobs/test/fixtures/registry-databases.ts, tools/db/databases.test.ts, create.slow.test.ts, tools/db/regions-target.mjs if it stores that role) get the second ring in their **setup**; no assertion is loosened. "dispatch-no-key" keeps its meaning with the new variable.

## Read

- autobuild/coord.mjs orders 606, 615, 618 and 625 (`node autobuild/coord.mjs orders | grep -E '^(606|615|618|625)\. '`); in autobuild/FINDINGS.md the line `TS6C-L2-1`; the row CF-TS6C-3 of docs/THREAT_MODEL.md
- packages/db/src/seal.ts, registry.ts, registry-write.ts, queue.ts (`queueDatabases`, the opening of a queue), migrate-targets.ts; packages/jobs/src/worker.ts, lane.ts, drain.ts; tools/db/databases.mjs, create.mjs; platform migration 3023
- docs/contracts/tenancy.md, the line of `dispatch_endpoint`; docs/design/part-30.md 2.2 and 2.12

## Owns

- the files of items 1 to 5 and their tests; `.env.example`; added lines in the documents of item 7; docs/DECISIONS.md (new lines at the end)

## Do not change

- migration 3023 and its grants (the workers read the row through it; a sealed text without its ring is nothing), the additional data of a sealed value, the format of a ring; docs/contracts/**, packages/*/test/contract/** (when a line there has to name the ring, `STATUS: BLOCKED` with the clause: that is decided by the owner's rule in CLAUDE.md, with a review of its own); the credential of `backup`, which is opened by the copy job and stays under the old ring: say in the report who can read that row
- no live key, no hosted project: unset `NEON_API_KEY`; the owner sets nothing in this step

## Done when

- the red test's failing line on the unchanged code stands in the report, and the test passes
- `git grep -n "loadSecretKeys(" -- packages tools ':!*test*'` shows no reader or writer of a role's credential that does not go through the one place of item 1; the report lists the hits
- `node autobuild/steps/ts6b-checks.mjs frozen`, `ci` and `hourly` each print ok (the workflows did not get the variable)
- the files of the gate named in ORCHESTRATOR_NOTES.md pass with `node autobuild/steps/ts6b-checks.mjs tests <files>`
- the report has `For HUMAN_TODO:` (one line: before the first hosted `dispatch` credential, make the ring with `openssl rand -base64 32`, set it for the two workers and on the operator's machine, in no project), `For THREAT_MODEL:` and `For FINDINGS:`
- `pnpm verify` exits 0 in one full run, with the line `Verify: exit 0 in <seconds> s` in the report

## Out of scope

Hosting the workers; a ring per database or per role beyond `dispatch`; the grants of 3023; `backup`.

## For the reviewer (Fable, high)

Read the code before this brief's reasons. Start in each process that is deployed (client API, portal API, staff API, the drain pass in both, the two workers, the CI jobs, the copy job) and ask: which rings can its environment hold, which sealed rows can its SQL role read, and what opens? Is there one way left, a fallback, a cache entry made under another ring, a test seam, a carried variable, on which `dispatch` opens without its own ring? Does a missing or broken ring stop anything that ran before? Does each message name the variable and nothing of its value? You repair what you find, and say it.
