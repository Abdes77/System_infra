STATUS: DONE

# TADL2S03: the wire: drafts, picture, tie, names, member

Built in the worktree of TADL2S02 (built and reviewed).

## Done when

1. **Both KAD14 lines; the surface test names the seven.** `npx vitest run packages/ads-wire-linkedin/test/conformance.test.ts --silent=false --reporter=verbose` prints `KAD14 28 of 28` and `KAD14 extras 7 of 7` (293 tests passed). `test/surface.test.ts` has a new test with the seven names of `linkedinAds` written out; no line of it was removed.
2. **A test each.** Header of an ad and none of a group: `test/drafts.test.ts` and the fixtures `deleteDraft/build*`. URN of an image with `_` and `-`: `test/images.test.ts` and `imageState/build.json`. Path and body of a tie hold the same two ids: `test/tie.test.ts`. 0, 51 and doubled ids refused: `test/manager.test.ts` (`pageNames`). An unknown word of a picture is `waiting`: `test/images.test.ts`. `accountOf` is null for the last three: `tie.test.ts`, `images.test.ts`, `manager.test.ts`, and over their fixtures `account-of.test.ts`.
3. **The member.** Fixtures `manager.identityState/answer-none-other-member`, `error-no-member`, `error-organization-member`; "our own row and another's with different states" and further hostile forms of `roleAssignee` in `test/manager.test.ts` ("identityState: whose right it is").
4. **The fixtures of `listIdentities` and the 28 pass unchanged.** `tadl2-checks.mjs fixtures TADL2S03` says ok (only new files).
5. **`pnpm test packages/ads-wire-linkedin`**: 31 files, 2009 tests, all passed. `src/wire.ts` is unchanged (`tadl2-checks.mjs scope`: ok).
6. **Gate**: `free`, `scope`, `extras` (all seven names), `fixtures TADL2S03`, `clean` say ok; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each exit 0. `report` and `verified` read this file, so they were not run by the builder.

Verify: exit 0 in 1768.4 s

It was the full `pnpm verify` under the shared lock (1579 test files passed, 26 skipped; 62621 tests passed, 48 skipped), after the last change to code, tests and `docs/DECISIONS.md`. An earlier run was stopped by a restart of the container (SIGTERM) and does not count.

Types in tests: checked once with a config below `.tmp/` that includes the tests of the package: no error in a file of this step; the one of `test/names.test.ts` line 24 (`isWellFormed`) was there before.

Rule 14: no search. Four requests to our own wire with the package's own helpers (`restRequest`, `objectPath`, `record`, `list`, `urn`, `bareId`, `idOf`, `idIn`, `readJson`, `parsing`); no dependency added, nothing copied.

Pages opened: on 23 December 2026, version `li-lms-2026-11`, under `https://learn.microsoft.com/en-us/linkedin/marketing/`:
- `integrations/ads/account-structure/create-and-manage-creatives`, "Delete a Creative": `DELETE …/creatives/{creative ID}` with `X-RestLi-Method: DELETE`, for a draft, a creative of a draft campaign or a failed video; 204 named below the section. As ours.
- `integrations/ads/account-structure/create-and-manage-campaigns`, "Delete a Campaign", and `…/create-and-manage-campaign-groups`, "Delete a Campaign Group": `DELETE` of a `DRAFT` one, no `X-RestLi-Method`; anything else gets the status `PENDING_DELETION`. As ours.
- `community-management/shares/images-api`, "GET a single image": `GET /rest/images/urn:li:image:…` (ours encodes the URN); `status` is `PROCESSING`, `PROCESSING_FAILED`, `AVAILABLE` or `WAITING_UPLOAD`, optional in the schema.
- `integrations/ads-reporting/conversion-tracking`, "Create a Campaign Conversion": `PUT campaignConversions/(campaign:…,conversion:…)`, both URNs encoded, body `{ campaign, conversion }`, 204. As ours.
- `community-management/organizations/organization-lookup-api`, "Batch Get Non-Administered Organizations": `GET organizationsLookup?ids=List(id1,id2)`, answer `results` by id with `localizedName`, `statuses`, `errors`. It names no limit of ids and does not show an id that cannot be given; its permissions table names `rw_organization_admin` and `r_compliance` only. Both stand in the note.
- `community-management/organizations/organization-access-control-by-role`: every sample names the member as `roleAssignee`.

All four new notes are `confirmed: false`; the note of `manager.identityState` states the new rule and stays `confirmed: false`.

Provides: members of `linkedinAds` (frozen, from `@erp/ads-wire-linkedin`), each with a note in `LINKEDIN_NOTES`
- `deleteDraft: WireOperation<{ kind: 'campaign' | 'ad_group' | 'ad'; id: string }, { id: string }>`, change
- `imageState: WireOperation<{ imageId: string }, { id: string; state: 'waiting' | 'ready' | 'failed' }>`, read
- `tieConversion: WireOperation<{ adGroupId: string; conversionId: string }, { id: string }>`, change; the id is the LinkedIn campaign's
- `pageNames: WireOperation<{ ids: string[] }, { id: string; name: string }[]>`, read
- `manager.identityState` (same signature) counts only rows whose `roleAssignee` is `urn:li:person:<ctx.accountId>`
- inside the package: `readRoles` also gives `member` per role and `members` of every wanted row; `restRequest` takes the method `DELETE` and the header value `DELETE`

Deviations: small points
- `test/account-of.test.ts` and `test/parse-never-throws.test.ts` are not under "Owns": the new names are added to its list of requests without an account and to `SUCCESS`, which the new fixtures need.
- `test/injection.test.ts`: a hostile text that is a well-formed image id (`__proto__`, `_`, `-`) is a right one for `imageState.imageId`, as member ids already are for `requestIdentity`.
- `identityState` also judges the `roleAssignee` of a brand page's row of the role; `pageNames` is `unreadable` also when an entry's own `id` differs from its key; an empty `status` of a picture is `unreadable` (line in `docs/DECISIONS.md`).
- `docs/ARCHITECTURE.md` ("LinkedIn ads wire") does not name the new exports; it is not among the files of this step.
- While working, a wrong formatter rewrote files of the package; they were restored from HEAD and the edits applied again with `biome`. `git status` shows only the files of this step.

For the reviewer and S09, S10:
- `tieConversion`, `imageState` and `pageNames` name no account in the request (`accountOf` null): that the ids belong to the tenant is for the door and the binding to check.

Skipped: none in this step. Nothing was sent to LinkedIn; its live check belongs to a later step.

Size: 197 + 352 (lines added: code, tests; JSON not counted)
