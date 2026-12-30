# T20D merge of main 13d894911: independent review

Reviewed 30 December 2026 on `claude/final-build-t20d-a`, head a5e8a62ae: merge 6c271f401 (parents 3854c6588 and 13d894911), then
76cf8ec2e and f6a6f1e2e. The reviewer did not build it; the builder's report was read last.

## Verdict

**Pass.** No fault in product code, in a test or in a contract. One low fault in a document was repaired. No limit, check or test is weaker.

Frozen file changed by the merge: `docs/contracts/permissions.md`.

## 1. The merge resolution

- Code and tests had two hand-resolved conflicts. `packages/api-contract/test/contract.test.ts`: main's list of keys with `portal.links`.
  `packages/db/test/tenant-tables.test.ts`: exact counts, 75 `keep` (main 74, and `portal_links`), 70 beside the feed and the payments.
- Compared with main, the files both sides changed lose nothing but lines the track rewrites. Compared with the track, no line is lost that
  main did not change itself, conflict markers apart.
- `docs/DECISIONS.md`: no line of main is missing; of the track's lines one is, the merge line that changed form (point 4).
- `docs/acceptance/suites.json` is main's whole; `autobuild/kpi.json` is main's with K1, K2 and `KP4`. Nothing under `tools/accept` differs from main.

## 2. Is a link still as closed as permissions.md §5.9 says

Yes, by reading main's diff 5067f0a71..13d894911 and by the suites below.

- **Portal contract, policy, resolved configuration:** main changed nothing in `packages/api-contract/src/portal`, `packages/permissions/src`,
  `packages/config/src/resolve.ts`, `packages/config/src/contract.ts` or the API schema of a configuration. So no new procedure, policy member
  or configuration member can reach a link. The list tests of `link-config` (config, API schema, blocks) pass on the joined tree.
- **Regions (TS7B):** `portalHostStage` refuses a tenant of another region before the gate, the rate limits and the link's row. Behind it
  `@erp/db` refuses the database, which the portal answers `NOT_FOUND`.
- **Stored totals (TS9C):** a store answers from them only with `rollups`; `withLinkAccess` passes none and uses no reporting handle.
  The store contract got no new method (only comments changed).
- **`keepParsed` (TVSP2):** published template documents are now one object shared by tenants. The caches of links are held by the loaded
  version of one tenant or by a resolution whose key starts with the tenant id, never by a document, so nothing is shared between tenants.
  `linkConfig`'s result is cloned before it is frozen.
- **Shared screens (TAS5):** member procedures under `assistant.share`; none is in the portal contract, and `portalFeaturesOf` does not pass the key.
- **Assistant:** `portalLinks.create`, `.options` and `.revoke` are `never`; `.list` is `read` and its answer is not kept.
- **Export, restore, moves:** `portal_links` is `keep`; the export leaves out `token_hash`. Main changed no list that would need the table.

## 3. The case about another region, tried with the guard removed

`links.test.ts`, "a link of a tenant another region serves is answered as an unknown host, before its row is read":

| Guard removed | Result |
| --- | --- |
| none | passes |
| `refusedHere` in `packages/server/src/portal/host.ts` | fails at `portal.me`: still 404, but with `RateLimit-*` headers an unknown host does not have |
| that one and the region check of `packages/db/src/tenant-db.ts` | fails: 200 with the record's label |
| only the one of `tenant-db.ts` | passes, as it should: the host stage answers first |

So the case holds the host guard and fails for the right reason. With the host guard alone removed no data leaves, because the second
guard holds. Both files were put back from copies; `git diff` is empty for product code.

## 4. The record lines of `docs/contracts/permissions.md`

- The text of §5.9 equals §5.8 of 3854c6588 (hash 3eb649bb, the text `T20Dmergemain.review.md` read) but for its number. The file is main's
  with that clause added; no line of main is missing.
- The changed line 0414e790, statement by statement: the clause was §5.7 in ef4cb4c8 and is the same text in 0414e790 (compared); main's text
  below it is 5d1f92e1 (compared); it was written first as a merge line of those two (it was, in 3854c6588); main's merge line of 9e639797
  names 5d1f92e1 as a parent (it does). All true.
- `docs/HOWTO.md`, "How to change a frozen contract", step 3: a hash can be a merge parent once, and anything else is a change with its own record and
  review. The line follows that, in the form TS9C (1b5ca973) and TAS5 (e843b018) used on main. The review it names read that merge and names the file.
- The new line e46387ac is a true merge line: its parents are the hashes of the file in the two parents of 6c271f401.
- `node tools/checks/frozen.mjs` and `--reviewed`: exit 0, 54 files.

## 5. The feature keys

| Procedure | Key | Where |
| --- | --- | --- |
| `portalLinks.options`, `.create`, `.list` | `portal.links`; the handler asks `portal` too | `packages/api-contract/src/contract/portal-links.ts` lines 9, 70, 112, 131; `packages/server/src/procedures/portal-links.ts` line 103 |
| `portalLinks.revoke` | `core`, exempt from the lock | `packages/api-contract/src/contract/portal-links.ts` line 150 |
| `portal.linkOpen` | `portal.links`; the portal's gate asks `portal` first | `packages/api-contract/src/portal/contract.ts` line 91; `packages/server/src/portal/state.ts` line 150 |

- `portal.links` is **new** with this track (`packages/config/src/feature-keys.ts` line 70, `packages/config/src/features.ts` line 318; main has neither) and
  **starts off**: it is not among the features of the standard plan (`tools/seed/platform.mjs`, from line 19), so a tenant has it only by a plan or an override.
- `portal` is **not new** (`feature-keys.ts` line 69, on main) and also starts off.
- `core` is **not new** and is **on** in the standard plan. So `portalLinks.revoke` answers for everybody from the release on. That is by design: an
  address in wrong hands can always be closed. For a tenant that never made a link it finds nothing (`NOT_FOUND`).
- Any other procedure called with a link (`portal.me`, `portal.config`, the reads) also needs `portal.links` (`packages/server/src/portal/rpc.ts`).

## Findings

1. **Low, repaired.** `docs/BUILD_REPORT.md`, "Final build, track T20D", names `autobuild/kpi.json` and `docs/acceptance/` as the source of its readings. Since the
   merge those files hold main's readings for K3 to K6 and the browser suites. Two lines now say where the track's readings are.
2. **Low, open, for the session.** CHAIN.md rule 8 says to keep main's `suites.json` and then run the track's own suites again. The second half was not
   done, so `suites.json` holds no reading of this track, and `kpi:k1` stands there as main's stop at its time limit. K1 and K2 were run by their own commands.

## What was run

| Command | Exit | Count |
| --- | --- | --- |
| `vitest run packages/server/test/portal/links.test.ts` | 0 | 28 tests |
| the region case, three times with guards removed | 1, 1, 0 as in point 3 (read from the output) | 1 test each |
| link and portal tests of config, all of api-contract, `link-config` of blocks, `portal-restrict`, three table and limit files of db | 0 | 21 files, 436 tests |
| `vitest run packages/server/test/portal` | 0 | 25 files, 403 tests |
| `portal-links`, `portal-links-ends`, `portal-users-roles`, `isolation/portal`, scim `deprovision`, sso `session`, billing-stage `matrix`, limits `rate` | 0 | 8 files, 287 tests |
| server `regions`, `assistant`, `export`; `lifecycle` of server-admin and db | 0 | 71 files, 2,075 tests |
| `pnpm check`, `pnpm typecheck` | 0, 0 | |
| `findings.mjs --report`, `report.mjs --extras`, `e2e-gate.mjs --reviewed` | ok | |

## Not verified

- Not run: full `pnpm verify`, `pnpm lint`, `pnpm test:e2e`, `pnpm test:a11y`, K1 to K7. The K1 and K2 readings of the merge are the builder's.
- The builder's trial of migration 2001 after higher numbers on scratch databases was not repeated.
- A real second region, a real reporting copy and a deployed portal do not exist here; the region case sets `APP_REGION` in one process.
- Main's own code was read only where it can reach a link.
