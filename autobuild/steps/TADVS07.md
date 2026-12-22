# TADVS07 · [needs TADS] Who may read the report (reviewed on Fable)

- Mark: needs TADS. T09A may be in `main` or not; both cases are settled below.
- Requirements: Q41.2011, 2031. Print them: `node autobuild/steps/tadv-checks.mjs req Q41.2011 Q41.2031`

## Outcome

A person or a program reads a tenant's advertising spending only with the right that the app's own report asks for, decided in one
function, before anything is read. Everybody else is refused, also a kind of caller nobody has thought of yet.

## Read

- autobuild/steps/TADV-contract.md; docs/DECISIONS.md, "TADV: names that differ from the spec" (T09A)
- packages/server/test/advertising/reach/cases/report-readers.json and cases.ts: the answers, worked out by hand
- packages/server/src/procedures/advertising/public.ts, packages/server/src/advertising/reach/report.ts
- packages/server/src/context.ts lines 200 to 335 (`withAccess`, `holdsGrant`); packages/server/src/middleware/context.ts;
  packages/server/src/middleware/rpc.ts lines 230 to 330
- if T09A is in `main`: packages/server/src/api-keys/{credentials,access,stage}.ts, role-access.ts
- packages/server/src/workflows/principal.ts lines 55 to 125 (`publishedConfig`, a role's rights read now); `rolesOf` of
  @erp/config, `grantsOf` of @erp/permissions
- packages/permissions/test/matrix/part-41.test.ts and part-10b.test.ts lines 1 to 90 (a matrix through the app)

## Owns

- packages/server/src/advertising/reach/may-read-report.ts (new); packages/server/src/procedures/advertising/public.ts (the
  refusal becomes the question)
- packages/permissions/test/matrix/part-41-report-oracle.ts, part-41-report.test.ts (new);
  packages/server/test/advertising/reach/may-read-report.test.ts (new)
- packages/server/test/isolation-inputs/advertising-tadv.ts (`valid`); docs/API.md; docs/THREAT_MODEL.md (one section)

## Do not change

- packages/server/test/advertising/reach/cases/** (TADVS01A). `holdsGrant`, `withAccess`, the middleware, anything of T09A.
  docs/design/** (rule of the run): see below.

## Interfaces and what is settled

- **The oracle and the matrix first**, from `report-readers.json` and the table of Q41.2011, then the function.
- `mayReadReport(ctx: RequestContext): Promise<boolean>`; it answers true in two cases only and ends with `return false`:
  1. a signed-in person: `ctx.user` and `ctx.session` are there, there is no key, the access is built (`ctx.policy`), and
     `await holdsGrant(ctx, 'config.edit.workflows')`. The `await` is proven by the refusal test: a promise alone is always true;
  2. a key of a tenant: `ctx.apiKey?.kind === 'api_key'` and no person; the role `ctx.apiKey.roleId` is read from the published
     configuration **at this call**, and `grantsOf(rolesOf(effective, [roleId]))` holds the same grant. The raw `body.grants` is
     never read; a role that is gone gives false.
  A context with both a person and a key, or with neither, is refused.
- **T09A is not in `main`:** `RequestContext` has no `apiKey`. Then only case 1 is built, a plain `return false` refuses all
  others, the key cases of the file run against the function with a made-up context where the type allows it and are otherwise
  listed in docs/DECISIONS.md, and the report has the line `For T09A:` with the two changes that track must make: the handler
  takes `accessContext`, and case 2. It is never opened "for now".
- Order in the handler: feature and switch, then `mayReadReport`, then `publicReport`. The refusal is `FORBIDDEN` without a reason
  that says more.
- **Differs from the spec:** the sentence for design part 9, 2.9 ("Grants are not held by a key (no public procedure needs one)")
  is not written by this step, because no step of a run edits `docs/design/**` (`autobuild/RULES.md`). The report has the line
  `For the chain session:` with the sentence ready to paste, and docs/API.md and docs/DECISIONS.md say it: a key still holds no
  grant; this one handler looks at the grants of the key's role; an existing key whose role is an administrator's can read the
  report as soon as `advertising.public` is switched on.
- `docs/THREAT_MODEL.md`: who could read the spending and what stops them.

## Done when

- every case of `report-readers.json` runs, through the app where a real caller exists, else on the function; the matrix has a row
  for each group of Q41.2031 (the person, another tenant's member, the key with and without the grant, the invented kind, the role
  that lost it a second ago, the read-only stage) and its oracle is written from the table, not from the code
- `may-read-report.test.ts` also: a member without the grant is refused through the ordinary address of the app; a preview as a
  role gives and takes nothing
- `pnpm kpi:k2 --gate` and `pnpm kpi:k1 --gate` pass; `pnpm test packages/server/test/isolation/procedures.test.ts
  packages/server/test/permissions` passes
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach
  packages/permissions/test/matrix/part-41-report.test.ts` passes
- `C needs`, `C scope`, the three `--only` phases pass; last `C save TADVS07`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`, `For the chain session:`

## Out of scope

- A new grant, a list of roles, a limit of calls.

## Review: on Fable, high effort

Required by the owner's rule of 22 December 2026 (permissions). The plan cannot name `fable` in `plan.json` without letting a
retry of a build run on it, so `ab.mjs` prints `opus`: **the track session starts this reviewer with the model `fable`, effort
`high`**, and changes nothing else of the printed action. Only when the account's Fable usage of the week is above 70 % does it
run on `opus`, and the reviewer then adds at the end of autobuild/FABLE_OWED.md:
`| TADV | TADVS07 | independent review of who may read the advertising report (permissions; done on Opus at high) | git log --oneline --grep '^TADVS07' |`

The reviewer did not see the work. The review report has a line that is exactly `Reviewed on: fable, high` (or
`Reviewed on: opus, high`), the model it really ran on; the gate asks for it. Work out the table again before reading the code;
then look for: a promise taken for an answer; a caller with both or neither identity; a role read from a draft, a preview or a
cache; a difference in answers that tells a refused caller whether the tenant advertises; what a new kind of credential would get.
