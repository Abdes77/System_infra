# TS6BS05a · Neon joined to creation, removal and the command

**Needs track T11F merged into this branch** (stop A) and the steps TS6BS03 to TS6BS05 and TS6BS10 to TS6BS12. If `node autobuild/steps/ts6b-checks.mjs ready-t11f` fails, stop: write `STATUS: BLOCKED` with that one reason and change nothing. Where the code differs from this brief, the code wins and the difference goes under "Deviations".

## Outcome

`pnpm db:create --host neon` creates, resumes and removes a database, in under 60 seconds against the stand-in (the second half of KDB4), and such a database is like `main` and leaks no credential, exactly as one of the host `local`. TS6BS10 to TS6BS12 built and proved the path with `local` and `postgres` and left the seams; this step opens them, runs every Neon case through them and repairs what the
cases show (Q30.26, Q30.27, Q30.28, Q30.29).

## Read

- packages/db/src/create.ts, tools/db/create.mjs; packages/db/src/hosts/index.ts, neon.ts, regions.ts, neon-api.ts; tools/neon-mock/server.mjs (its header and exports)
- packages/db/test/hosts/support.ts, create.slow.test.ts, remove.slow.test.ts, like-main.slow.test.ts, neon.slow.test.ts; packages/db/test/registry/no-leak-commands.slow.test.ts; tools/db/create.test.ts, create.slow.test.ts
- autobuild/reports/TS6BS03.md, TS6BS04.md, TS6BS05.md, TS6BS10.md, TS6BS11.md and TS6BS12.md (their "Deviations")

## Owns

- packages/db/src/create.ts (the host list, the one place of what differs by host, repairs a case shows), packages/db/src/hosts/** and tools/db/create.mjs (repairs a case shows; `HOST_NOT_BUILT` goes when nothing uses it)
- the test files named under "Read" (added cases; of the existing ones only the refusals of `neon`, which are replaced); docs/DECISIONS.md (new lines at the end)

## Interfaces

- `CREATABLE_HOSTS` gains `'neon'`; the refusals of `neon` in create.slow.test.ts and create.test.ts are replaced by what now holds: no `NEON_API_KEY` is refused before stage 1 without a trace (`HostError('config')`), and so is a region Neon lacks, such as `ca` (`checkRegion`, "use --host postgres with a database made by hand"), with no request made.
- `NEON_API_KEY` and `NEON_API_URL` reach the adapter through `registryEnv` (TS6BS07) and the `env` of `hostFor`, also with `--target`; nothing else in the path reads them.
- Pooled URLs: `client` and `admin` get `HostDatabase.poolerHost`, `migrator`, `dispatch` and `backup` the direct host, each with the TLS parameters of the owner URL (`sslmode=verify-full` at Neon). Against the stand-in both hosts are the loopback host, so the difference is proven with an injected `hostFor` that answers Neon-shaped hosts.
- The stand-in's server is the shared local server: the loopback rule of `create.ts` holds for it (no role made, no password set). It must never hold for a `.neon.tech` host.
- Removing a creation that broke off, the case "no migrator credential": for `neon` the host's `remove` runs also with an empty reference, because the adapter looks the project up by its exact name `erp-<id>` and never deletes another one, and a project left behind costs money. For `local` the rule stays: only with a reference.
- One Neon project is one server, so two databases at Neon never share one; the look at host and port (stage 3) runs all the same.
- A failure at Neon after the project was made (a 5xx, a timeout) leaves the `preparing` row with its reference, and the next run goes on with the same project: at no point are there two.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- One stand-in per test file (`startNeonMock({ port: 0, apiKey: … })`), closed in `afterAll`; afterwards no database `erp_neon_…` of the run is left.

## Tests (added to the existing files)

- create.slow.test.ts: `neon` reaches `active` with `accepts_new` false, `shared` and `dedicated`; stopped after `registered` and after `host` and started again: one project, one row, one credential per role (the later stages do not differ by host: TS6BS10 stopped `local` after each); a stored reference lost between the answer and the row: the project is adopted, not made twice; a 5xx at the wait, then resumed; Neon-shaped hosts give the right host per role; no key and region `ca` leave no row.
- remove.slow.test.ts: a `retired` Neon database is removed (project and database gone, 404 afterwards), twice; a creation stopped at `registered` and one stopped at `host` with an empty reference are removed by name; a project of another name is never deleted; a run that stops after the project was deleted is finished by the next.
- tools/db/create.slow.test.ts: create, again (`is active already`), `retired`, removed, all with `--host neon`; a wrong Neon key; the wall time of a creation with the stand-in under 60 s, printed as `KDB4 neon <s>` beside `KDB4 local <s>`.
- like-main.slow.test.ts: its one function runs for a database made through the stand-in too. no-leak-commands.slow.test.ts: `db:create` with `--host neon` (create, resume, a failing host, a wrong key, remove), the Neon key among the searched secrets, in every encoding the file uses for the others.

## Done when

- `node autobuild/steps/ts6b-checks.mjs ready-t11f` prints ok
- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/create.slow.test.ts:24 packages/db/test/hosts/remove.slow.test.ts:24 packages/db/test/hosts/like-main.slow.test.ts:12 packages/db/test/registry/no-leak-commands.slow.test.ts:9 tools/db/create.test.ts:9 tools/db/create.slow.test.ts:10 packages/db/test/hosts/index.test.ts packages/db/test/hosts/neon.test.ts packages/db/test/hosts/neon.slow.test.ts packages/db/test/hosts/neon-api.test.ts tools/neon-mock/test/server.slow.test.ts packages/db/test/registry/no-leak.test.ts` prints ok
- `git grep -n "HOST_NOT_BUILT" -- packages tools` finds nothing; the report quotes both KDB4 times
- the report has the part `Plan changes needed:` (briefs TS6BS14 to TS6BS16 and the prompt of the security review, or `none`), and docs/DECISIONS.md has a line `- TS6BS05a: …` for the removal of a broken-off Neon creation by name

## Out of scope

New calls to Neon (a defect in the adapter or the stand-in is repaired only if a case shows it, and named in the report); the live test (HUMAN_TODO, TS6BS16); a branch as a database (TS6E). Rule 14: no search.

## For the reviewer

Read this step's own diff and, as its only review, the whole of TS6BS04 (`git log --grep '^TS6BS04: '`: tools/neon-mock/**, `PORTS`): its shapes against its brief, loopback only, databases dropped, honest tests. In tools/neon-mock/server.mjs only this track's additions are to be read; the branch half is track T11F's, reviewed there.
Can a run end with two projects, with a project nobody knows, or with a password set on a server that is not this database's?
