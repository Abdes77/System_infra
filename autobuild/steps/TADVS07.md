# TADVS07 · [needs TADS] Who may read the report (build: opus; only the review: fable, high)

- Mark: needs TADS. T09A is in `main` (checked by TADVS00 and TADVS01B): both cases below are built.
- Requirements: Q41.2011, 2031. Print them: `node autobuild/steps/tadv-checks.mjs req Q41.2011 Q41.2031`

## Outcome

A person or a program reads a tenant's advertising spending only with the right that the app's own report asks for, decided in one
function, before anything is read. Everybody else is refused, also a kind of caller nobody has thought of yet.

## Read

- autobuild/steps/TADV-contract.md; docs/DECISIONS.md, "TADV: names that differ from the spec" (T09A)
- packages/server/test/advertising/reach/cases/report-readers.json and cases.ts: the answers, worked out by hand
- packages/server/src/procedures/advertising/public.ts, packages/server/src/advertising/reach/report.ts
- packages/server/src/context.ts lines 230 to 365 (`withAccess`, `holdsGrant`); packages/server/src/middleware/context.ts;
  packages/server/src/middleware/rpc.ts lines 230 to 330
- packages/server/src/api-keys/{credentials,kind,access,stage}.ts; packages/server/src/role-access.ts (`publishedConfig`, a role's rights
  read now); `rolesOf` of @erp/config, `grantsOf` of @erp/permissions
- packages/permissions/test/matrix/part-41.test.ts and part-10b.test.ts lines 1 to 90 (a matrix through the app)

## Owns

- packages/server/src/advertising/reach/may-read-report.ts (new); packages/server/src/procedures/advertising/public.ts (the
  refusal becomes the question)
- packages/permissions/test/matrix/part-41-report-oracle.ts, part-41-report.test.ts (new);
  packages/server/test/advertising/reach/may-read-report.test.ts (new)
- packages/server/test/isolation-inputs/advertising-tadv.ts (`valid`); docs/API.md; docs/THREAT_MODEL.md (one section)
- packages/server/test/api-keys/{access,stage}.test.ts: the report, which TADVS06 asserted as refused, answers an administrator's key

## Do not change

- packages/server/test/advertising/reach/cases/**, cases.ts, cases.test.ts (TADVS01A). `holdsGrant`, `withAccess`, the middleware,
  anything of T09A. docs/design/** (rule of the run): see below.

## Interfaces and what is settled

- **The oracle and the matrix first**, from `report-readers.json` and the table of Q41.2011, then the function.
- `mayReadReport(ctx: RequestContext): Promise<boolean>`; it answers true in two cases only and ends with `return false`:
  1. a signed-in person: `ctx.user` and `ctx.session` are there, there is no key, the access is built (`ctx.policy`), and
     `await holdsGrant(ctx, 'config.edit.workflows')`. The `await` is proven by the refusal test: a promise alone is always true;
  2. a key of a tenant: `ctx.apiKey?.kind === 'api_key'`, no person, and the access is built (`ctx.tenant`, `ctx.db`,
     `ctx.policy`); the role `ctx.apiKey.roleId` is read from the published configuration **at this call**, and
     `grantsOf(rolesOf(effective, [roleId]))` holds the same grant. The raw `body.grants` is never read; a role that is gone gives
     false.
  A context with both a person and a key, or with neither, is refused.
- The branch "T09A is not in `main`" of the spec falls away: no line `For T09A:`. Every case of the file with a
  key that can really exist runs through `/api/v1` with a real key; only the invented kind and the access that was not built run on
  the function.
- Order in the handler: feature and switch, then `mayReadReport` with the plain `RequestContext`, then `accessContext`, then
  `publicReport`. `accessContext` throws when no access was built; asked first it would answer an error of the server where the cases
  want `FORBIDDEN`. The refusal is `FORBIDDEN` without a reason that says more.
- **Differs from the spec:** the sentence for design part 9, 2.9 ("Grants are not held by a key (no public procedure needs one)")
  is not written by this step, because no step of a run edits `docs/design/**` (`autobuild/RULES.md`). The report has the line
  `For the chain session:` with the sentence ready to paste, and docs/API.md and docs/DECISIONS.md say it: a key still holds no
  grant; this one handler looks at the grants of the key's role; an existing key whose role is an administrator's can read the
  report as soon as `advertising.public` is switched on.
- `docs/THREAT_MODEL.md`: who could read the spending and what stops them.
- **A fault found on the way in what is already in `main`** (T09A, the middleware, TADS) is written with number, area, severity and who
  repairs it, never with its steps (contract, section 3: the repository is public). This holds for the report, the review report and
  `FINDINGS.md`; the steps go to the track session in the final message. A fault of this step's own code is mended here.

## Done when

- every case of `report-readers.json` runs, through the app where a real caller exists, else on the function; the matrix has a row
  for each group of Q41.2031 (the person, another tenant's member, the key with and without the grant, the invented kind, the role
  that lost it a second ago, the read-only stage) and its oracle is written from the table, not from the code
- `may-read-report.test.ts` also: a member without the grant is refused through the ordinary address of the app; a preview as a
  role gives and takes nothing; a key whose role holds the grant while the access was not built is refused by the function itself
- `pnpm kpi:k2 --gate` and `pnpm kpi:k1 --gate` pass (they hold the matrix folder and packages/server/test/isolation)
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach
  packages/permissions/test/matrix/part-41-report.test.ts packages/server/test/permissions packages/server/test/api-keys` passes
- `C needs`, `C scope`, the three `--only` phases pass; last `C save TADVS07`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`, `For the chain session:`

## Out of scope

- A new grant, a list of roles, a limit of calls.

## Review: on Fable, high effort

**Required.** The owner's rule of 22 December 2026 (`autobuild/COORDINATION.md`, section 13, of the owner's plan) asks for Fable
at high effort for "the independent review, before the merge, of a change to tenant isolation, sign-in or permissions". For this
review it replaces `autobuild/CHAIN.md` "Fable reviews wait for the owner", `autobuild/CHAIN_C.md` difference 4 and the line
"never on Fable" of `autobuild/CHAIN_E.md`, as the chain session's start message of this track says.

- `plan.json` cannot name `fable` without letting a retry of a build run on it, so `ab.mjs` prints `opus`. **For the review, and
  only for the review, the track session starts the agent on `fable`, effort `high`.** The build stays on the printed model.
- Only when the account's Fable usage of the week is 70 % or more does the review run on `opus`. The track session then gives the
  reviewer the reading, and the reviewer adds this line at the end of autobuild/FABLE_OWED.md; without a reading of 70 or more the
  gate fails:
  `| TADV | TADVS07 | independent review of who may read the advertising report (permissions; done on Opus at high; Fable usage: <reading> %) | git log --oneline --grep '^TADVS07' |`
- The review report has a line that is exactly `Reviewed on: fable, high` or `Reviewed on: opus, high`: the model you really run
  on. Later gates (`C reviewed`) read it again, also when this review was dropped.

**For the reviewer.** You did not see the work. Run only `node autobuild/steps/tadv-checks.mjs tests
packages/server/test/advertising/reach/may-read-report.test.ts
packages/permissions/test/matrix/part-41-report.test.ts`; the gate runs everything else after you, and you never run `pnpm verify`
(this replaces rule 4 of your rules and point 4 of your prompt). Work out the table again before reading the code; then look for:
a promise taken for an answer; a caller with both or neither identity; a role read from a draft, a preview or a cache; a
difference in answers that tells a refused caller whether the tenant advertises; what a new kind of credential would get.
