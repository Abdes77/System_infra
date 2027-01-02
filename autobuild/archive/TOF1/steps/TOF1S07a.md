# TOF1S07a · Kinds of record, held by the access policy

Depends on: TOF1S06b. Requirement Q42.108 (kinds). This is a change of permissions: `docs/REQUIREMENTS.md` section 12.

## Outcome

While a company is on an offer that names kinds of record, it adds and changes records of those kinds only. Everything it has stays: it can read, search, export and delete all of it. "New" and "Edit" are not shown for the others, because the screens follow the policy. A company without such an offer notices nothing. When it pays, every kind is open again at the next request after the payment event, at the latest 30 seconds later.

## How this step is worked

- **A command the permission check refuses stays refused.** It is not tried in another form or by another tool; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address, and nowhere (code, tests, comments, report, commit message) an account of how a limit could be passed. Say what the function does and what a customer gains.
- **No offer is special:** no branch, name or number in code comes from the trial or the free version. Tests make their own offers.
- **Only the stand-in for Stripe.** Nothing is bought, no key is asked for.
- **Long commands run detached**, one after another, output in `.tmp/`, and are not looked at every few minutes. Neither the builder nor the reviewer runs a whole `pnpm verify`. The gate runs all tests of `packages/{server,server-admin,api-contract,db}` in six parts (`autobuild/steps/tof1-gate.mjs`), about 65 minutes, so you do not run them all. Your own runs are `pnpm test packages/permissions/ packages/config/ packages/server/test/offers/ packages/server/test/portal/ packages/server/test/workflows/ packages/server/test/inbox/ packages/server/test/schedule/`.
- **They/them** for people. The checks in `autobuild/plan.json` stay as they are; no limit is raised, no test weakened. Where a test of today must change because the behaviour asked for here differs, the report names the test and the sentence of the specification.

## Read

- `docs/design/part-42.md` 4.4, 4.5, 7; `docs/contracts/permissions.md` §2.9, §2.10, §3.11, §6.1; `docs/HOWTO.md` "How to change a frozen contract"
- `packages/permissions/src/policy.ts:400-440` (`readOnlyPolicy`: the pattern), `packages/permissions/test/read-only.test.ts`
- `packages/config/src/server/loader.ts:204-300` and `loadAccess`, `resolvedFor`, `ownShape`; `portal.ts` (`loadPortalAccess`), `portal-link.ts` (`loadLinkAccess`); `packages/config/test/server/resolve-cache.test.ts`
- `packages/server/src/context.ts:240-300`; `role-access.ts`; `portal/{access,link,rules}.ts`; `inbox/records.ts`; `schedule/records.ts`; `packages/server/src/middleware/cache.ts` (`ttlCache`)

## Owns

- `packages/permissions/src/policy.ts` (and its export), `packages/permissions/test/limit-writes.test.ts` (new)
- `packages/config/src/server/{loader,portal,portal-link}.ts`, `packages/config/test/server/offer-kinds.test.ts` (new)
- `packages/server/src/limits/offer-kinds.ts` (new) and every place that gives a policy to a store, see Interfaces
- `packages/server/test/offers/{kinds,store-callers}.test.ts` (new); `packages/server-admin/src/procedures/trials.ts`, its contract comment and test: only the refusal `not_yet` of `recordTypes` goes
- `docs/contracts/permissions.md` (a new clause after §2.10; the loaders' input where they are named), `tools/contract-frozen.json` by `pnpm contract:record`; lines at the end of `docs/DECISIONS.md`

## Do not change

- `readOnlyPolicy`, `intersectPolicies`, `buildAccessPolicy`, the record store, `middleware/runtime.ts` (another track changes it), `packages/server-admin/src/procedures/tenant-config.ts` (staff's store is not narrowed).

## Interfaces

- **`limitWrites(policy: AccessPolicy, typeIds: readonly string[]): AccessPolicy`** in `@erp/permissions`, pure, the argument unchanged. For every type outside the list, and for `all`: `create` and `update` are `{ allow: false }`; of the named actions `export` stays and every other is `{ allow: false }`; `read`, `delete`, `hidden`, `readonly` as they are. A policy with `all` gets the listed types written out with their own rule, so that they stay open. Laws, tested over generated policies: never opens anything; twice is once; reading, exporting and deleting are untouched.
- **Keys and ids.** An offer names keys; a policy is keyed by type id. The loader finds the ids through the schema it has. A key the company has no type for is nothing. A kind it lists stays that kind when the company renames it.
- **`LoadAccessInput.recordTypes?: readonly string[] | null`**, the same for `loadPortalAccess` and `loadLinkAccess`: null or absent is all. It is an input given at each request, **part of `resolvedKey`** (sorted, each once), and the policy given to resolving is the narrowed one. A configuration kept for one list is never answered for another. A preview is narrowed too.
- **`limits/offer-kinds.ts`:** `offerKinds(tenantId): Promise<readonly string[] | null>` by `tenant_offer_kinds`, kept 30 seconds per company and process, one reading at a time per company. A failed read keeps the last answer; without one it throws, as a failed `tenant_runtime` does. `forgetOfferKinds(tenantId)` for the process that changed it (S09b).
- **Where it is applied:** `context.ts` (both loads), `shell/locks.ts:116`, `access-explain.ts:142` (the explanation shows the narrowed rights; it gives no reason of its own), `procedures/data-sources.ts:76`, `portal/access.ts:74`, `portal/link.ts` and `procedures/portal-links.ts`, `role-access.ts` (workflows, API keys, the assistant's keys), `inbox/records.ts`, `schedule/records.ts`. What the last two do with a refused write stays theirs: say in the report what a customer's message or a booking then does, and that nothing is tried again without end. If a queue would do so, that is repaired here.
- **`store-callers.test.ts`** lists every call of `createRecordStore` in `packages/server/src` with why it is right: narrowed, or it only reads. It fails on one that is not in the list. The callers today: `context.ts:293`, `role-access.ts:76`, `usage-sweep.ts:55`, `schedule/records.ts:78`, `access-explain.ts:371`, `inbox/records.ts:76`, `procedures/portal-links.ts:135`, `procedures/csv.ts:310` and `:397`, `print/access.ts:62`, `portal/link.ts:137` and `:163`, `portal/access.ts:88`, `portal/rules.ts:164`.
- **Checks at publishing** (`workflows/publish-check.ts`, `procedures/publishing.ts`, `api-keys/schema.ts`) judge what may be configured, not what is written now: they stay as they are. If you find that one writes, it is narrowed.

## Done when

- `limit-writes.test.ts` holds the three laws and a table over create, read, update, delete, export and a named action, for a listed type, another type and `all`
- `offer-kinds.test.ts`: two lists give two configurations and never one kept answer; without a list the key and the answer are those of today, byte for byte
- `kinds.test.ts`, with an offer of two kinds made by the test: a record of a third kind is refused for a member, an administrator, an API key, an import, a workflow, the assistant, the portal and a public link; a record of the two kinds, a comment on a third and a saved view work
- the same for inbound mail and a booking on a plan that has them
- existing records of the third kind are read, listed, searched, exported and deleted; the configuration has no "New" for it
- after the stand-in's payment event the third kind can be added at the next request that reads anew; a test sets the clock, no test waits
- `store-callers.test.ts` passes and goes red when a caller is added
- `trials.offers.save` takes kinds, and a test says so; the permission suites of today pass unchanged
- the clause, the frozen record and a DECISIONS line that names this a change of permissions are there; every short command of this step in `autobuild/plan.json` exits 0; the report `autobuild/reports/TOF1S07a.md` holds `Whole run: GitHub's run on the draft pull request, owed after the review of TOF1S07a`, `Deploy:` and `## Closing block`

## For the reviewer

You did not see the work. Start from the writes, not from the diff: list every place that creates or changes a record and follow each to its policy. Then the kept configuration: which inputs of the answer are not in its key? Then a failure of the read: does any path go on with "all"? Do two processes disagree for longer than 30 seconds? The change is reviewed a last time before the merge (`docs/REQUIREMENTS.md` section 12); leave in your report what that reviewer should open first.

## Out of scope

- Numbers (S07b), the page of staff (S08a), offers without an end (S09a).
