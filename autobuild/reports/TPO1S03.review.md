# Review of TPO1S03 · Tables of the channels and the feature keys (5802, 5803)

No isolation hole. My first reading asked for no change; a second, independent reading of 9331d27c4 named gaps in the table, and I repaired those I agree with. The table was too permissive: it let through values the briefs never write.

Verify: exit 0

(`pnpm verify`, 3,434 s, log `.tmp/verify-TPO1S03-review.log`: 2,645 test files passed, 34 skipped; 117,792 tests passed, 63 skipped. No code changed after it. `pnpm db:migrate` ran twice before it: 5808 applied, then 0 files. `tools/seed/platform.test.ts` ran once more after it and passed.)

## Found and changed

1. **F1, medium: `org_unit_ids` took nulls, several dimensions and any length.** Empty means everybody, so `{NULL}` read by code that drops nulls opens a channel. New check `post_channels_org_unit_ids_check`: no null, one dimension, at most 200 ids. 200 is the most units the API takes in one save of a member (`ORG_MEMBERSHIP_ITEMS_MAX`, `packages/api-contract/src/contract/org.ts`); a unit covers those below it.
2. **F2, low to medium: the consent columns were not tied together, and revision 0 stood.** New checks `post_channels_consent_whole` (all three or none) and `post_channels_consent_text_rev_min` (at least 1). Looked at first: TPO1S06 and TPO1S08b clear all three at once; `posts.auto.consent` (design section 8, TPO5) stores person, time and revision together; erasing a member (design part 12, 2.33) keeps his id, so `consent_by` is not nulled.
3. **F5, low: the case "run twice on a filled database" proved little of the policy.** It now compares the policy's roles, command and permissive flag with the migrated state after the second run, and another tenant writes its own row, reaches no other one and is refused (`42501`) for a row of the first.
4. **F6, low: no two-tenant case for the count of channels.** New case UI-04 in `packages/server/test/isolation/connection-uses.test.ts`. Row security alone would also make it pass, so it proves the answer, not the `tenant_id` in the query. The new case of `uses.test.ts` is now U-32; U-31 was taken. The builder's report still says U-31.

The three checks are in the new file `packages/db/migrations/tenant/5808_post_channels_checks.sql`, which can run again, and are mirrored in `packages/db/src/schema/tenant.ts`. Eight refusing cases name the constraint each value breaks. One DECISIONS line.

## Left out, and why

- **`automatic` is not tied to a consent (part of F2).** It would break the plan: `posts.channels.set({ automatic })` allows it under `customize` in TPO1S06b, before any consent exists (TPO5), and LinkedIn and TikTok need no consent (design section 14, screen 5). A test holds that the table takes it.
- **An empty `name` stays allowed (F3).** No brief says what to write when a network gives no name. `FoundAccount.name` is a plain string, the pretended network's wire answers `''` for a missing one (`packages/posts/src/stand-in/wire.ts`), and TPO1S06's cleaning can empty a name. With a check, `add` would fail, and so would the write of the daily check. A test holds it.
- F4 and F7 were left, as told.
- Repeated ids in `org_unit_ids` stay allowed; they change nobody's access.

## Checked before, still true

- **Columns against design section 4**: all 20 named columns of 5802 are there with their names, states, defaults and unique key. Added: `checked_at` and `check_due_at` (last asked apart from asked next, TPO1S09d), `created_at`, `created_by`, `updated_at` (as the other tables); all in the brief, with a DECISIONS line. 5803 is one nullable column without a default.
- **Tenant B's row as A, own script** (`psql` as `erp_client`, both tenants with the same account id and `connection_id`, rolled back; run before 5808, which changes no policy or grant): A read its own row only; `select for update`, update and delete reached 0 rows of B; an insert for B, both `on conflict do update` forms and a move to B were refused. B's row was unchanged, and without a tenant 0 rows. Policy and grants are those of `inbox_channels`.
- **Use of a connection**: registered with `table`; only `removed` does not count.
- **Restore**: `keep`, in neither `VERSIONED` nor `REMOVALS`.
- **Feature keys**: eight, off, and in neither seeded plan. In the test database only the plan `isolation` holds them: `packages/server/test/isolation/world.ts` gives it every tenant key on purpose. The two edits outside "Owns" are needed, and no assertion changed.
- **Rule 7**: nothing was copied; `THIRD_PARTY.md` needs no row.

## Frozen and forbidden files

Changed frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`): none.
Paths the builder was not allowed to change (`packages/db/test/contract`, `docs/contracts`, `packages/server/test/connectors/send/moved-golden.json`): none changed by the builder, none by me.

`autobuild/state.json` in the diff is the orchestrator's; I did not review it.

## Lines for later steps

Open points: TPO1S06 has to decide what a channel without a name is called; the table takes `''`.
Open points: the table takes a `removed` channel that still names its connection; clearing `connection_id` is the code's work (TPO1S08).
For Fable: taking the last unit off a channel opens it to everybody, and no check of the table can stop that; look at `set` (TPO1S06b) and at whatever removes an org unit.
For Fable: nothing in the table asks a consent for `automatic`; TPO5 must ask for it at `posts.auto.start` and before each automatic post, at the networks that need one.
For the live check: none
Plan changes needed: TPO1S18 (Q7, "5800 to 5806"), TPO1S20 ("5800 to 5807, no other number" and the line `Deploy:`) and TPO1S21 ("migrations 5800 to 5807") have to name tenant 5808 too.
Plan changes needed: TPO1S06b: `set` refuses more than 200 units with an answer of its own, else the table's `23514` reaches the caller. TPO1S06, TPO1S08b: a test that plants a consent gives all three columns.
