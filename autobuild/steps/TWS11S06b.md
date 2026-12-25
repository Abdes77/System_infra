# TWS11S06b · Pictures: hide, remove, make room, and count them as stored

Ruling of the chain session, 24 December 2026: findings TWS11-S06-1 and TWS11-S06-5 are closed by this track, in this step. It has procedures and deletes files: independent review with planted faults.

## Outcome

No migration: `4549` is S08's, and none is needed.

1. **Every picture has its file row.** `storedChange` (`brand-pictures.ts`) writes, in the same change as the row of `tenant.knowledge_images`, a row of `tenant.file_objects` with the same id: `kind` `knowledge_image`, `status` `clean`, `content_type` `image/webp`, its real `size` and `sha256`, `uploaded_by` null, a name without anything from the page (`picture.webp`). So `storage_bytes`, the staff export, the restore's look for missing objects and the tenant's deletion cover it like every file.
   Then the special case for `knowledge_images` in the staff export goes again, or each file would be in the archive twice: `packages/server-admin/src/lifecycle/export.ts` is as in `origin/main` (the part `pictures`, `STORED_FILES`), and `storedPictureIds` in `brand-pictures.ts` with its entry in `packages/server/package.json` goes too. The cases in `test/export-delete/export-delete.test.ts` and `test/lifecycle/export.test.ts` stay, with `file_objects/<id>`. An export that was cut off in the part `pictures` cannot exist yet (nothing is deployed). The kind is **not** added to `OBJECT_FILE_KINDS`: `readFile` must not hand out one by its id.
   **Beside the pictures of sites** (TWS1 S06, on its branch only: `putSitePicture`, `addSiteImage`, `dropStoredPicture`; read `git show origin/claude/final-build-tws1:packages/server/src/sites/images.ts`, call and copy nothing of it): the order here is the same (bytes with no transaction open, then the change with both rows, then the bytes away when it failed or the picture was there already). A site keeps files of its own with ids of their own, so a picture used in both is two files, each counted once. The report says so in a line `Storage count:`, and a test proves that a repeated or failed picture adds nothing.
   **The quota**: look at how the uploads ask `storage.bytes` (`checkQuota`). A reading that has no room left stores no further picture and ends quietly with a code on the audit row, like `no_store`; it never refuses the tenant's own uploads something else.
2. **Four states, from the two rows**:
   | State | `hidden` | file | Counts for the 60 | Counts in storage |
   |---|---|---|---|---|
   | shown | false | there | yes | yes |
   | hidden by a person | true | there | no | yes |
   | removed by a person | true | gone (`file_objects.deleted_at`) | no | no |
   | cleared away | no row | gone | no | no |
   A picture a person hid or removed is never shown again by a reading, by the same bytes at another address, by removing the website and adding it (or another) again: the row stays for its `sha256`. A removed one keeps no `alt` and no `page_url` (null). S06's rule that a reading shows hidden ones again (`isWithdrawn`) goes: nothing but a person hides now.
3. **Making room.** Only when a new picture needs a place and all are taken (59 for a photo, 60 for a logo, as S06 has it): one that the site dropped is cleared away for it, in the same change. Dropped: `source` `website`, shown, and after a whole reading (`isReadWhole`) no page row of the website names its id in `pictures`, whatever the state of that row (a page that only failed drops nothing). The one longest there goes first, photos before logos. Never: a picture the site still shows, one of source `file`, the one `logoId` names.
   So a run with every place taken asks for a new candidate only when one can be cleared.
4. **Removing the website** (`removeSource`): its shown pictures are cleared away; the ones a person hid become "removed"; the ones a person removed stay so. The logo a person chose (`logoId` `from: 'person'`) stays shown with its file.
5. **The files go by a job**: the change that takes a picture away writes `job.knowledge.pictures.clear { fileIds }` (at most 100 an event), never a call to the store inside a transaction. The job `knowledge.pictures.clear` (queue `bulk`, feature **`core`**, as `files.sweep` and for its reason: it must run with `knowledge.*` off) removes the object first and then sets `deleted_at`, only for rows of kind `knowledge_image` of its own tenant that no shown or hidden-by-a-person picture names; safe to repeat; a store that fails is tried again and never leaves `deleted_at` on bytes that are still there.
   A file whose picture was cleared or removed but whose job was lost is found by the daily `files.sweep` or by a rule of its own beside it (`docs/HOWTO.md`, "Store a file of a new kind", point 4). Say which, and why.
6. **Procedures** (feature `knowledge.profile`, scope `tenant`, grant `customize`, as `knowledge.profile.*`), after `profile` in the contract, handlers, isolation inputs and the billing-stage matrix:
   - `knowledge.images.list` (`read`): shown and hidden pictures, not removed ones: `id`, `source`, `role`, `alt`, `width`, `height`, `pageUrl`, `hidden`, `version`, and `url`: a link signed by the object store that ends soon (`signDownload`, `inline`, the time the attachments use), null without a store. Shown first, then by age; at most 200. Never `objectKey` or `sha256`.
   - `knowledge.images.hide` (`change`): `{ id, expectedVersion, hidden }`; showing again needs a free place, else `VALIDATION` `knowledge_picture_limit` (path `hidden`); it clears nothing away.
   - `knowledge.images.remove` (`change`): `{ id, expectedVersion }`, final, also for the picture that is the logo.
   Unknown, removed or another tenant's id: `NOT_FOUND`; stale version: `CONFLICT`; a write under the tenant's knowledge lock.
7. **The logo**: `chooseLogo` never takes a hidden or removed picture; when the logo a reading set is hidden or removed, the best shown one of the last reading takes its place at the next run, and until then readers leave it out as today. A logo a person chose is never replaced; hiding it leaves the profile without one.
8. **The alternative text is text about people too** (TWS11-S07b-8): `altOf` in `packages/knowledge/src/profile/brand-pictures.ts` judges it with `personalFact` as a fact of category `team` and keeps null when it is refused ("Anna Berg, 070-…"). A picture without its text is still a picture. Nothing is deployed, so no stored row needs a repair.
9. **A private fact about a person in every category** (ruling of the chain session, 25 December 2026, 04:43 UTC, closes TWS11-S07b-9): the model chooses the category, so the category must not decide. `personalFact` (`packages/knowledge/src/profile/people.ts`) applies `sensitive` and `private_details` in EVERY category whenever a person is named or can be told from the text; "Anna Berg has diabetes" under `other` is refused like under `team`. A fact about the business that names no person stays: its telephone number, its address, "we help people with dementia". `team_elsewhere` stays for `team` only. Names are found by form and by what stands beside them, with no list of names; what is not found stands in the report. The 5 ms limit stays; the call in `extract.ts` does not change.
   **Membership of a trade union** (TWS11-S07b-10, same ruling: stays refused): it is a special kind of personal data in European law, so "member of the plumbers' union" about a person goes. A company's own membership of a trade body ("the firm is a member of the plumbers' guild") names no person and stays stored.
10. **A restore and the versions** (main since 9d38f8b31, `packages/server-admin/src/restore/versions.ts`, KR3-1 to KR3-18): a restore gives every row a version above all the tenant ever had. A row deleted for good must leave its last version in the audit entry `REMOVALS` names, one action a table; `record-version.test.ts` searches the code for such deletes. Pictures that are cleared away are deleted in changes of other actions (a stored picture, a removed website): find the way that is true for all of them, for example the greatest version of the cleared rows in an entry the restore can read, or no delete at all but a row that counts as gone. Never `HARMLESS_KEYS` or a changed test to get green. Say in the report what was chosen.
11. Audit rows and events carry ids and states, never an address, a text or a key.

## Read

- `autobuild/steps/TWS11-common.md`; the report and review of TWS11S06; `brand-pictures.ts`, `sources.ts` (`removeSource`, `hidePictures`), `profile.ts` and `read.ts` (readers of pictures: read, do not change); `docs/HOWTO.md` "Store a file of a new kind"; `packages/server/src/jobs/file-jobs.ts`; `packages/server/src/adapters/{object-store,files}.ts`; `packages/server/src/usage-sweep.ts`; `packages/server-admin/src/restore/count.ts` (step `objects`)

## Owns

- one entry in `packages/server-admin/src/restore/versions.ts` and its test's lists, if item 10 needs it;
- `people.ts` of `packages/knowledge/src/profile` and its test (item 9);
- `brand-pictures.ts` of the server and `altOf` in that of `packages/knowledge/src/profile`, with a test; new `packages/server/src/knowledge/pictures.ts` (list, hide, remove, clear); the pictures' part of `sources.ts`; a job in `jobs.ts`; contract, handlers, isolation inputs, isolation jobs, matrix; `packages/server-admin/src/lifecycle/export.ts` (back to main's); a row in `knowledge-door-allow.json`; catalog text of the new code; tests; the sentences in `docs/{ARCHITECTURE,HOWTO,RUNBOOK}.md` and `docs/DECISIONS.md`; the five rows in `autobuild/FINDINGS.md` (S06-1, S06-5, S07b-8, S07b-9, S07b-10)

## Never

- Put a table's name together so that `knowledge-door` or another check does not see it: SQL on a knowledge table stands in a listed file of the knowledge folder.

## Do not change

- `profile.ts`, `read.ts`, `restore.ts`, `packages/server/src/images`; `usage-sweep.ts`; `OBJECT_FILE_KINDS`; migrations

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- `pnpm test packages/knowledge packages/server/test/knowledge packages/server/test/procedures packages/server/test/isolation packages/server/test/files packages/server/test/billing-stage/matrix.test.ts packages/api-contract/test packages/server-admin/test/export-delete packages/server-admin/test/lifecycle packages/server-admin/test/restore` passes; `pnpm check:contract` passes
- `storage_bytes` rises by the file's exact size when a picture is stored, stays when it is hidden, falls by it once a removed one's job has run
- the export holds each picture's file once, hidden ones too, removed ones not, and none of another tenant: with a planted fault in the test (a row whose `object_key` names another tenant's object) nothing of it is in the archive
- each row of the table of item 2 against: a reading again, the same bytes at another address, removing the website, adding it again, adding another one
- room: 60 shown and one dropped by the site, a new photo comes in and exactly that one goes; nothing dropped: nothing goes and nothing is asked for; a page that failed; a reading not whole; a run beside a person who shows a hidden picture again (never over 60)
- the job: cut off between object and row, twice at once, the store failing, `knowledge.*` off, ids of another tenant in its event: nothing of theirs is touched
- the tenant's deletion leaves no object of a picture in any state

- item 9: the same sentence under every category the extraction knows, red before the change; names of several languages, one word, with a title, in capitals; for each a fact of the business beside it that stays; one test for the difference between a person's union and the firm's guild; all 482 cases of `people.test.ts` stay green, unchanged unless the ruling contradicts one (say which)

## For the reviewer

Item 9: plant "only category team" again and see tests fail; try places, products and company names that look like a person ("Anna Berg Dental AB", "St. Mary Hospital"): what a business must be able to say stays.
Can a file be deleted that something still shows, or stay for ever after a person removed it? Can one tenant see, hide or remove another's? Read every reader of `tenant.knowledge_images` and of `file_objects` (does the new kind come up in a list of attachments, in a record's files, in csv, print or kept files?). Plant faults in the rule of "dropped", in the count, in the tenant's condition of the job and of `list`, and see tests fail.

## Out of scope

- The screen (S10f); uploading pictures; pictures a site took for itself (TWS1 keeps its own copies).
