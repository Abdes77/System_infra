# TPO1S03 · Tables of the channels and the feature keys (5802, 5803)

## Outcome

A company's channels have their table, isolated like every tenant table; the end of a refresh token has its column; the feature keys
this track needs exist and are off.

## Read

- docs/design/part-58.md section 4 (rows 5802, 5803) and D26 in section 2
- docs/HOWTO.md: "Add a tenant table", "Add a feature key", "Say that your module uses a connection"
- the tenant migration that made `integration_oauth`, and 4630_assistant_files.sql (newest form)
- packages/server/src/connectors/uses.ts lines 60 to 80 and 410 to 430; packages/config/src/features.ts (form)

## Owns

- packages/db/migrations/tenant/5802_post_channels.sql, 5803_oauth_refresh_end.sql; packages/db/src/schema/tenant.ts; packages/db/src/tenant-tables.ts (one line)
- packages/db/test/tenant-rows.ts, client-role.extras.json (one entry each), packages/db/test/post-channels-table.test.ts; packages/server/test/isolation/world.ts
- packages/db/test/tenant-tables.test.ts: two pinned counts of the kind `keep`, 65 to 66 and 63 to 64 (one more than what you find, should `main` have moved them again), in the titles too, TPO1 at the end of the list of tracks in the first title, and one comment line: the table is new, no other count or rule changes (DECISIONS line)
- packages/server/src/connectors/uses.ts (one registration) and one added case in packages/server/test/connectors/uses.test.ts: an active, a paused and a removed channel on one connection count 2; no existing case changes; packages/config/src/features.ts and the list in packages/api-contract/test/contract.test.ts

## Do not change

- The frozen `packages/db/test/contract/**`: a tenant table enters through `client-role.extras.json`. No plan gets a new key; the seed's override comes with TPO1S07c.

## What to build

**5802 `tenant.post_channels`**, key `(tenant_id, id)`: `network` (pattern `^[a-z][a-z0-9_]{0,39}$`), `external_id` (1 to 300), `parent_external_id`, `name`
(at most 200), `connection_id` (null once it is gone), `status` (`active`, `paused`, `sign_in_again`, `removed`), `sign_in_ends_at`, `warned_at`,
`checked_at`, `check_due_at` (`timestamptz`, null: due now), `automatic` (false), `consent_by`, `consent_at`, `consent_text_rev`, `comments` (false), `comments_wanted` (false), `inbox_channel_id`,
`org_unit_ids uuid[]` (`'{}'` is everybody), `facts jsonb` (`'{}'`, at most 16 kB), `error_code` (`^[a-z][a-z0-9_]{0,59}$`), `version`, `created_at`,
`created_by`, `updated_at`. Unique `(tenant_id, network, external_id)`; index `(tenant_id, connection_id)`; `tenant_fn.protect`; kind `keep`.

- `checked_at`, `check_due_at`, `created_*` and `updated_at` are additions to the design's list (DECISIONS line): the check (TPO1S09d) keeps when it last asked apart from when it asks next. One column for both would make a missed question due again at once after a new sign-in.
- **`version` here is a save lock, and nothing else has to be done for it**: `docs/HOWTO.md`, "Add a tenant table", step 4 asks for entries in `VERSIONED` (packages/server-admin/test/restore/swap-support.ts) and `REMOVALS` (restore/versions.ts) for `restore` tables only. `post_channels` is `keep`: a restore never swaps it, and an entry in the first list would turn the swap's tests red.
- A check of the table: `active` needs a `connection_id`. No foreign key that deletes a channel with its connection: the channel stays as
  `sign_in_again` (TPO1S08). Use the form the other tables with a `connection_id` have.

**5803**: `tenant.integration_oauth.refresh_ends_at timestamptz`, null where the vendor gives none.

**Not in the spec**: every tenant table with a `connection_id` must be registered, else `packages/server/test/connectors/uses.test.ts` fails:
the kind is `post_channel`. A removed channel is no use; `tableUse` cannot say that (it counts every row), so use the general form
`{ kind, table, count }` **with `table: 'post_channels'` in it**: `unregisteredConnectionTables` reads `use.table`, and without it the table counts as not registered.

**Feature keys**, off and in no plan: `posts.core`, `posts.facebook`, `posts.instagram`, `posts.linkedin`, `posts.google_business`, `posts.tiktok`,
`posts.x`, `posts.youtube`. `posts.core` says in its description that it works only with `connectors.core` and `connectors.oauth`. The
other keys of design section 8 come with their tracks.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S03.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S03.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S03.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S03: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Compare the columns one by one with design section 4, and say which are added and why. Read and write tenant B's row as A with your own script.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S03.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- both migrations run twice and on a filled database
- tenant A neither reads nor writes B's channel, also when its row names B's `connection_id`
- an active channel without a connection, a malformed network or code, and a second row for the same account are refused by the table
- a new row has `checked_at` and `check_due_at` null, and the two are written apart
- the eight keys exist, are off and in no plan
- the use of a connection counts channels that are not removed; `uses.test.ts` has that case and finds the table registered; `tenant-tables.test.ts` passes with 66 and 64

## Out of scope

- Reading or writing channels in the server (TPO1S06); storing `refresh_ends_at` (TPO1S05).
