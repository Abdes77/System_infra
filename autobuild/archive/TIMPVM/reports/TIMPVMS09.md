STATUS: DONE

# TIMPVMS09 · Documents

Only documents changed. Nothing was checked against Microsoft, and no document says so.

## Done when

- **The documents have their sections.**
  - `docs/ARCHITECTURE.md`: "Reading from Outlook contacts (track TIMPVM)", at the end, with the line "For TIMPVW".
  - `docs/BUILD_REPORT.md`: "Final build, track TIMPVM", at the end.
  - `docs/HOWTO.md`: one row `pnpm test:live intake-microsoft` after `intake-pipedrive`.
  - `docs/HUMAN_TODO.md`: 12.TIMPVM-1 to 12.TIMPVM-6 after the last line of part 40, each with `Confirm:`; they refer to 12.TIMP-3 and 12.TIMP-5.
  - `autobuild/FABLE_OWED.md`: the last column of the TIMPVMS03 line now reads `3e3fb9aa2, 9cfa0ae61` (from `git log --oneline -E --grep '^TIMPVMS03[a-z]?: '`).
  - **Sentences against code:** written from the connector, the two source files, the live test and `.env.example`; test counts and readings from the step reports.
- **No line of another track removed.** `git diff --numstat`: ARCHITECTURE 153 0, BUILD_REPORT 56 0, DECISIONS 1 0, HOWTO 1 0, HUMAN_TODO 17 0, FABLE_OWED 1 1 (the track's own line). `autobuild/state.json` (9 2) was already modified before this step and is not mine.
- **`node tools/verify.mjs --only check`** (run last, after all edits): `check ok: layout, pins, ..., ai-catalogue, selftest`, `verify: pnpm check ok in 80.2 s`, `verify: ok in 80.4 s`.
- No full `pnpm verify` (gate note).

## Screens owed

None is built. They go to the chain session, not to `autobuild/UI_DEFERRED.md`. No API procedure of this track exists; connecting uses `connections.types`, `connections.create`, `connections.test`, `connections.oauth.start` and `connections.oauth.status`; reading gets its procedures with TIMPVW.

| Track | Step | Screen | What it needs |
| --- | --- | --- | --- |
| TIMPVM | TIMPVMS09 | Platform picker and sign-in for Outlook contacts | The platform in the picker and "Connect with Microsoft" (`connections.create`, `connections.oauth.start`, `connections.oauth.status`; the button itself is also owed by TOAU). Words for: an administrator must allow the app (with the text of 12.TIMPVM-5); Conditional Access stops it ("sign in again" or "your company's rule does not allow it"); the mailbox is not in the cloud (use a file) |
| TIMPVM | TIMPVMS09 | Choice of what to import | The two objects (contacts, distribution lists), folders as a choice of what to import, and private matters (birthday, spouse, children) left out until the person asks for them (TIMPVW's procedures; `groups_not_given` shows why the lists are missing) |
| TIMPVM | TIMPVMS09 | Reading progress and result | Words for `cursor_expired` ("read again from the start") and the other codes, and for each notice code: `default_folder_unknown`, `too_many_folders`, `changes_not_kept`, `folder_gone`, `internal_address`, `groups_not_given`, `group_gone`, `members_cut` (meanings in `docs/ARCHITECTURE.md`; TIMPVW's procedures) |

A choice of folders is not something the source takes today (it has no parameters and reads all folders); the wiring would have to filter by the columns `parentFolderId` and `folder`, or the source gets a parameter.

## For the orchestrator

- **For `docs/THREAT_MODEL.md`** (out of scope here), findings of TIMPVMS07 and its review that belong there and are not in it: TIMPVM-1 (`run.ts` counts a page with only `deleted` as empty, so more than 6,000 in a row end a read of changes in `bad_answer`), and a lookup taking every 404 as "deleted" when the whole mailbox starts to answer 404.
- TIMPVM-1 is still open in `packages/server/src/intake/sources/run.ts` (track TIMPV1); its test in `microsoft-harden.test.ts` asserts today's behaviour and its last expectation turns round with the repair.

Deviations:

- 12.TIMPVM-6: the brief asks to "connect, read, move a contact, read the changes" in a test workspace. The app has no button for an OAuth sign-in (`autobuild/UI_DEFERRED.md`, TOAU) and nothing starts a read before TIMPVW, so the line says that only the connection can be tried until then and that the reading is 12.TIMPVM-4 (line in `docs/DECISIONS.md`).
- K6 is recorded as it is: limits met, but the shell is 1.63 kB larger than the reading before TIMPVMS08, so "not worse than at the start" does not hold to the letter; the start of the branch itself was not measured.

Skipped:

- The live check against Microsoft: `docs/HUMAN_TODO.md` 12.TIMPVM-4, `INTAKE_MICROSOFT_ACCESS_TOKEN=... pnpm test:live intake-microsoft`.

Existing code (rule 14): documents only, nothing searched. No screen (rule 16).
