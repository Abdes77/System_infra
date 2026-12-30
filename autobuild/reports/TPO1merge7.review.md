# TPO1, seventh merge of main (5656e4d24a): independent review

30 December 2026. Reviewed: the merge commit 739bef56b9 (parents 0861aca6d4, this track, and 5656e4d24a, main; common
commit 287ac68c80). The reviewer did not see it being made.

**Verdict: the merge is sound. No changes needed.** Nothing of main and nothing of this track is lost, doubled or out of
order. By reading and static checks only: no test that uses the database was run (the list is below).

## Findings

| # | Severity | Finding | What was done |
| --- | --- | --- | --- |
| 1 | low, before the gate of TPO1S20 | `BEFORE` in `autobuild/steps/tpo1-e2e.mjs` is 250, read at 287ac68c80. Main brought twelve browser tests; the merged tree lists **262** in 95 files, none of this track. Too low a number hides tests that vanish | left: a reviewer does not edit `autobuild/steps/`. It stands under `Plan changes needed:` |
| 2 | info | Briefs written while Meta had no wire no longer fit it (below, "For the later step that enters the wire"). No code is wrong today: nothing imports `packages/posts-wire-meta` | listed |
| 3 | known | `tools/test/count-baseline.json` is main's | left, as ordered |

## 1. The files both sides changed

- 44 files were changed by both sides, 20 of them with a conflict. For the 43 beside the count baseline, each line was
  counted in the common commit, in both parents and in the result: 37 hold exactly both changes. The other 6 differ only in
  lines both sides rewrote, read one by one: the titles of the two contract tests, the comment in `staff-roles.test.ts`,
  the counts and titles in `tenant-tables.test.ts`, the last condition of the filters in `packages/server/src/testing.ts` and
  `packages/server/test/billing/support.ts` (`automations.*`, then `posts.*`; `finance.periods` once in each).
- Every file only this track changed is byte for byte this track's; every other file is main's.
- Order: main's entries, then ours, in feature keys, features, contract, tables and lists. In `schema/platform.ts` and
  `schema/tenant.ts` each table is whole.
- Counts, computed from the code: `TENANT_TABLES` has 65 `restore`, 77 `keep`, 2 `counter`, 9 `transient`, 7 `guard`;
  72 `keep` beside the two of the feed and the three of payments. 123 feature keys, none twice. `support` in
  `staff-roles.test.ts`: version 7 and four names less than now, right with 3310, 3901, 4302 and 5807.
- `docs/DECISIONS.md`: main's text, this track's section whole, main's further sections; no conflict mark is left.

## 2. What git does not show

- Migrations: 5800 to 5808 are new files, main's are 2001, 4400 to 4402 and 5980 to 5989. No function, trigger, table or
  constraint is made or replaced by both. Files are applied by name when not yet recorded, so ours also run on a database that has 5989.
- Main's new checks (`automations-registered`, `neutral-words`) and its stricter ones (`literal-text`, `layout`,
  `design-colors`, the allow lists of `egress-only` and `knowledge-door`) pass on our files.
- `deleteTenant`: main's automation tables, then our three, both after the row of the tenant. Export columns, restore
  treatment, `fingerprint` of the isolation world, extras of the client role, the inputs and the threat rows of the platform
  functions: both sides are in each.
- Main's alert `signup_plan_unavailable` names no connector. The three OAuth alerts name main's connectors and ours.
- Main's tests that ask over all staff procedures, permissions, keys or tables either go over the list or look at one prefix
  (`automations.`, `recordTypeMoves.`, `lifecycle.`); none has a fixed total that our additions change. Main added no tenant
  procedure list that ours must join: this track has no tenant procedure, so no assistant rule row.
- Functions of main that our files call (`conflict`, `refuse`, `cleanReason`, `idIssues`, `lockTenant`, `staffNames`) kept
  name and form; the type check of all packages concerned passes.
- `packages/posts/src/wire.ts` and `packages/posts-wire-google` were not changed by main since the common commit.

## 3. Frozen files

Changed in the merge commit against one of its parents; both sides' texts are unchanged, no file was changed by both:

- `docs/contracts/tenancy.md` (this track: §1.7 and five rows of §3): the text this track had, reviewed earlier. Accepted.
- `packages/db/test/contract/platform-api.test.ts` (this track: five names, `CLIENT_ONLY`): as this track had it. Accepted.
- `docs/contracts/permissions.md` (main): main's, byte for byte. Accepted.
- `packages/config/test/contract/helpers.ts` (main): main's, byte for byte. Accepted.

`tools/contract-frozen.json` fits all 54 files; `node tools/checks/frozen.mjs --reviewed` passes. This review changed none.

## For the later step that enters the wire:

`packages/posts-wire-meta` exports `facebook` and `instagram`. Thirty of their requests (not tried: a second page
of a list, the state of a container, one comment at Instagram, the publishing of pictures, a Reel or a container) were put through `checkRequest` and the rules of `page-tokens.ts` with the
vendor `meta`: **all pass**, the version is `v27.0` on both sides, and `accountOf` answers null for `accounts`, `granted` and the
upload alone. What the step must fill:

1. **Entry.** Two entries in `wires.ts`, `@erp/posts-wire-meta` in `packages/server/package.json` and the lock file,
   `T('posts-wire-meta')` in `.dependency-cruiser.cjs`; the rule "only `wires.ts` and tests" already covers it by its pattern. The
   state of Facebook and Instagram becomes `ready` or `not_configured`: only LinkedIn is then the network with a connector and no
   wire, so tests that expect `not_built` for Meta (TPO1S07, S07c) take LinkedIn.
2. **Hosts and upload place.** Facebook: `graph.facebook.com`, and `rupload.facebook.com` for the upload; Instagram: the first
   alone, no upload place. The key is `reel`. `/video-upload/` is confirmed by `docs/research/posting-meta.md` (`fb.reel.start`,
   `fb.reel.upload`): with and without a version behind it.
3. **The rule for our own reader of accounts does not fit Meta's ids** (TPO1S07d: "the first number of the path, up to `_`").
   An honest wire would be refused, with the alarm:
   - a comment on Facebook is `<post>_<comment>`, so `GET`/`POST /9001_4001`, `/9001_4001/comments` begin with the number of a post;
   - a Reel (`/<video>`), a container, a medium and a comment at Instagram are one number that is no account;
   - at a Page of the new kind a post can begin with another number than the Page's id (open, `fb_post_id_page`).
   Decide by operation and path, not by the number alone. The first number **must** be the row's for: `feed`, `photos`, `video_reels`,
   `subscribed_apps`, `media`, `media_publish`, `content_publishing_limit`, and `facts` of Facebook (`/<page>?fields=id`).
4. **The table of `object`** (address names no account; the wire's `account` must be the row's, the Page's token alone guards):
   Facebook `prepare` and `look` of a Reel, `edit`, `remove`, `comments.list`, `one`, `answer`, `hide`, `figures`; Instagram `prepare`
   and `look` of a container, `remove`, `comments.list`, `one`, `answer`, `hide`, `figures`. Never `publish`. For a post `<a>_<b>` with
   `account` set, `accountOf` answers `account` **without comparing `a`**: our reader is the only one to see it. Decide what it says of a foreign `a`.
   Ids in a body (`attached_media`, `video_id`, `children`, `creation_id`) are looked at by nobody: use only ids stored for this channel.
5. **A closed list of query names for Meta**, as Google has one: `fields`, `filter`, `order`, `limit`, `after`, `hide`, `metric`, `period`,
   `appsecret_proof`. `hide` goes with `POST` and no body.
6. **A lost Page role comes as another word.** For 190/492 the wire says `refused`, `role_missing`, not `sign_in`, and `by_hand` in answer
   to a removal. `deadSignIn` looks only at the class `sign_in`, so `account_missing`, on which TPO1S09 turns the channel, **would never come**.
   Read code and subcode from the answer whatever the class says, or map `role_missing` of a call for a channel. `role_missing` also is the word of
   `FoundAccount.blocked`.
7. **102/492** is the same to the wire. `connectors/send/page.ts` knows 492 beside 190 only and says `sign_in_again` for 102/492:
   `pageRefusal` must make `account_missing` of both, or one lost Page turns all channels of the sign-in.
8. **`is_transient`.** The wire makes `unclear` of a 190 that says so. The read of the Page's token looks at 190 first, and `pageRefusal` gets no such
   member: one failure that passes would turn every channel. Decide: hand it on, or treat such an answer as passing in `page.ts` (shared with advertising).
9. **Other dead codes.** The wire calls 463, 464 and 467 as codes of their own `sign_in`; TPO1S07d's list (102, 190, 459, 483) does not have them, so they become
   `unclear`. 104 is `wrong_proof`, our mistake: `page.ts` calls it `sign_in_again`, `pageRefusal` must stay null. A 401 with JSON and no code is `unclear` in the wire, never dead.
10. **`facts` and a lost Page** (TPO1S09, third way). `not_found` from the wire is 803 or 100/33, code `gone_or_no_right`: Meta says it for a missing right too, which "is no
    lost page". And every request for a channel reads the Page's token first: at Facebook a lost Page is refused there, where code 100 is null and turns
    nothing, so `facts` is hardly reached. Decide which answers count and whether `facts` of Facebook asks with the sign-in's own token.
11. **The table of codes** has to take the wire's 23, which no entry exports: `account_restricted`, `already_public`, `blocked`, `by_hand`, `draft_gone`, `duplicate`,
    `gone_or_no_right`, `invalid`, `link`, `media`, `no_figures`, `no_right`, `not_ready`, `not_supported`, `quota`, `rate`, `role_missing`, `signed_out`, `text`, `unknown`,
    `upload`, `wrong_proof`, `wrong_token`. `already_public` comes with `unclear` while preparing and means "look", not "prepare again".
12. **`SendPlan.appId` is filled by nobody.** No brief of this track names it. Without it the wire never answers `ours: true` for a post of Facebook's list, and only `ours: true` counts as
    found there. It is the client id of the Meta app (`OAUTH_META_ADS_ID`), given by the server, never by the caller. `comments.fields.read` needs it too.
13. **The Reel's upload is not what TPO1S07b says**: it has **no body**, the header `authorization: OAuth …`, and `file_url` with **our signed address of the customer's file**; no proof, so
    `secrets` is `oauthAccessToken` alone. That header is as secret as the upload address: in no log, error or row.
14. **Webhook fields of Instagram** stand on the `facebook` wire, with the Page as the account; `instagram.comments.fields` is `not_offered`. TPO1S07 allows only the wire of the row's network and
    asks its feature and switch. The step for comments must decide the way for an Instagram channel, also where `posts.facebook` is off.
15. **`granted`** answers every permission with the state granted; a list that goes on, or one permission with two states, is `unclear`. It fits `needs`.
16. **`accounts`.** Both wires list the accounts of both networks: keep those of the network asked. One Page without a name, or one joined Instagram account without name and username,
    makes the whole list `unclear`, against "a name that cannot be read does not remove the page" of `docs/research/posts-sign-in.md`: such a customer can connect nothing. Names come uncut and
    uncleaned. The task `MANAGE` is enough at Instagram, not at Facebook, other than TPO1S06 says (`CREATE_CONTENT`).
17. **Reads by `GET` only** holds for both wires without an exception row.

Then, for the machine that sends (TPO2): the list "What the caller must do himself" in `docs/ARCHITECTURE.md`, section of track TPO10, and its lines "for TPO2" in `docs/DECISIONS.md`. The files must be
served so that `facebookexternalhit/1.1` may fetch them; no brief of this track names that.

## Tests to run with the database, once it is free

- `packages/db/test/`: `tenant-tables`, `platform/staff-roles`, `contract/platform-api`, `contract/client-role`, `post-channels-table`, `post-costs`, `post-platform`, `ads-pace`, `automation-tables`,
  `automation-units-table`, `portal-links-table`, `migrate/migrate`, `migrate/repair-5984` (each `.test.ts`)
- `tools/seed/platform.test.ts`
- `packages/server-admin/test/`: `coverage`, `gate/gate`, `overrides/no-record-data`, `fleet/alert-rules`, `fleet/ads-rules`, `fleet/alerts-resolve`, `posts/costs`, `posts/switch`, `staff-roles/matrix`,
  `staff-roles/main-permissions`, `trials/lock-order`, `lifecycle/delete`, `export-delete/export-delete`, `restore/outside`, `boundary/audit`, `automations/procedures`
- `packages/server/test/`: `isolation/platform-api`, `isolation/client-functions`, `isolation/client-role`, `isolation/connection-uses`, `isolation/staff`, `isolation/automations`, `isolation/fleet`, `isolation/lifecycle`,
  `export/export-secrets`, `billing-stage/matrix`, `posts/switches`, `connectors/oauth-dialects`, `connectors/oauth-return`, `connectors/oauth-refusals`, `connectors/operation-sources`, `connectors/social-connectors`,
  `connectors/uses`, `connectors/send/hooks`, `connectors/send/moved`, `connectors/send/repairs`, `connectors/send/vendors`

Open points: the tests above are owed; until they ran, the merge is proven by reading, types, checks and the tests that need no database.
Open points: `tools/test/count-baseline.json` is main's and is made anew from a whole run.
For Fable: points 3, 4 and 6 to 8 above decide whose account a request names and when a sign-in counts as dead; read the finished `accounts.ts` and `answers.ts` against every request and error row of `packages/posts-wire-meta`.
Plan changes needed: `autobuild/steps/tpo1-e2e.mjs`: `BEFORE` 262 for main 5656e4d24a (250 and twelve new), with its line in the comment.
Plan changes needed: TPO1S07d: the wire of Meta is there. Points 1 to 12, 15 and 17 above; "Out of scope" and the state `not_built` name Meta no longer once it is entered.
Plan changes needed: TPO1S07 and TPO1S07c: `not_built` is shown with LinkedIn once Meta is entered (point 1); the door fills `appId` (point 12).
Plan changes needed: TPO1S07b: the Reel's upload has no body and carries the signed address of the file in a header (point 13).
Plan changes needed: TPO1S07e: the row `/video-upload/` of Facebook is confirmed (point 2).
Plan changes needed: TPO1S06: points 14 and 16. TPO1S09: points 6 to 10.
Verify: not run, `git show --cc`, `git show --remerge-diff`, a count of every line of both sides; `tsc --noEmit -p .` in posts, posts-wire-meta, config, db, api-contract, api-contract-admin, i18n, jobs, builder, server, server-admin, apps/admin and apps/client (all 0); `biome check` on the merged files and the packages this track touches (no error); each check of `tools/checks/index.json` by itself but `deploy-build` and `selftest` (all 0), and `frozen.mjs --reviewed` (0); 16 test files that need no database, with every database address fenced off: `tools/test/{vitest-projects,verify-no-browser}`, `packages/api-contract/test/contract`, `packages/api-contract-admin/test/contract`, `packages/i18n/test/i18n`, `packages/posts-wire-meta/test/{recorded,account-of,accounts,whole,errors,fields}`, `packages/server/test/connectors/registry`, `packages/server/test/connectors/send/{importers,rules}`, `packages/server/test/automations/registry`, `packages/server/test/settings-module/catalog` (all passed); the list of the browser tests, with a configuration that starts nothing.
