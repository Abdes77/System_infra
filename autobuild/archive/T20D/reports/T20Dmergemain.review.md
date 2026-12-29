# T20D merge of main 5067f0a71: review

Written by the reviewer of T20DS05, who did not build the merge (`549c63100`, repairs `d9000c3bc`). The same reading covers the
step; its report is `autobuild/reports/T20DS05.review.md`. Nothing of the merge's source was changed by this review.

## Result

No fault found in the merge's code. One fault in its proofs: the request case that was to prove the creator judged with `applied`
passes without `applied`. A case that fails without it was added (below). Everything else under "Where an independent reviewer
must look" was read, and the three repairs of the merge were tried with the control taken out.

## What was checked, and how

- **`packages/permissions/src/portal.ts`** (`branchesOf`, `branchLike`, `linkedRule`, `tiedRule`) against
  `packages/records/src/store/condition.ts` and `packages/permissions/src/policy.ts`, read whole. A branch keeps its `action`; an
  unknown action, a malformed `via` and a refused condition refuse the rule, as the store does; the linked type's rule never
  loses a part. Proved by a run: with the action dropped in `branchLike`, `portal-restrict.test.ts` fails in two cases and the
  request case "a way in that asks for the right to update the record shows a link nothing" fails with a real row read (a line of
  the quote the link must not see). The file was restored byte for byte.
- **`closeUnreachable`** (`packages/config/src/server/portal-link.ts`): with its filter on `action` taken out the link still reads
  no row (the store finds no target once `readOnlyPolicy` refused `update`), but the type stays a type for the link (`200` and an
  empty list for `404`). So the filter is what keeps the type out of the configuration, as §5.8 says. The config case "a branch
  that asks to update the record it leads to opens nothing" and the request case both fail without it.
- **`creatorCoversLinkRole`** and **`publishedNow`** (`packages/server/src/procedures/portal-links.ts`): both give the published
  schema, as §5.8 says. With `applied` taken out, the config case "a condition on a field hidden from the creator, by their role
  or with it" fails, and the request case of T20DS05 "a condition on a field that is hidden from the creator closes the link at
  the next request" **passes**: the creator's roles name that field themselves, so `covers` refuses without `applied`. Added in
  `packages/server/test/portal/link-attacks.test.ts`: "T20D attack 4: a condition on a field that the store hides from the
  creator with another closes the link too" (a default that reads the hidden field, with a control). It fails without `applied`
  (`expected 200 to be 404`) and passes with it.
- **A limit of 0**: `portal.linkMaxDays` 0 leaves no time a link may end (the lower bound is above the upper); the three rates at
  0 refuse every link request. Read, and the cases named in the step's report ran green.
- **`packages/config/src/link-config.ts`**: `autoNumber.at` and `convertMoney` are left out; read only.
- **`docs/contracts/permissions.md` §5.8**: "The linked type", "Closed" and "The creator" say what the code does. The file differs
  from main by the clause alone; its two record lines are in `docs/DECISIONS.md`; `node tools/checks/frozen.mjs` exits 0 (54 files).
- **Sign-in and membership**: `packages/server/src/auth/instance.ts`, `scim/provision.ts`, `scim/mapping.ts` and `auth/members.ts`
  are byte for byte as main has them. Every path that removes or adds a member still ends the links: `members.remove`
  (`clearRoles`), the accepted invitation (`instance.ts`, `clearLeftRoles`), the directory (`removeAccess`), single sign-on
  (`giveRoles`, `revokeLinksOf` beside main's seats). The directory writes the membership first and the roles after; the threat
  model names that gap.
- **Tenant isolation**: `packages/server/test/isolation/portal.test.ts` holds every case title of both sides (44; main's 34 are
  among them). The only hunks resolved by hand are a count made exact (15 member procedures) and a comment.
  `packages/db/src/tenant-tables.ts`: `portal_links` is `keep`. `packages/server-admin/src/lifecycle/export-columns.ts`: every
  column of `portal_links` but `token_hash`, which stands in the list of columns left out.
- **The assistant** (`packages/server/src/assistant/rules/portalLinks.ts`): `portalLinks.list` decides in its handler, on each
  call, by the caller's own `manageMembers`; the row's `grounds: 'overflow'` is main's value for an answer that is not kept. The
  assistant's runner itself was not traced: it is main's.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks (4561 cases; tenant tables 156 of 156, procedures 354 of 354, jobs 77 of 77).
  `pnpm kpi:k2 --gate`: exit 0, 26113 of 26113.

## Findings of the merge's report

T20D-F5, F6 and F7 stand as written; none is repaired here (their files are not this track's). The restore class `keep` of
`portal_links` agrees with what F5 says of a restore.

## Not checked

`pnpm test:e2e` and `pnpm test:a11y` were not run. The full `pnpm verify` is reported in `autobuild/reports/T20DS05.review.md`.
