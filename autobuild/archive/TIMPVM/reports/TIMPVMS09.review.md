# Review of TIMPVMS09

Eight corrections, all in sentences the step itself wrote; documents only. Open at high: 0.

## Found and changed

In `docs/HUMAN_TODO.md`:

1. **Medium: 12.TIMPVM-4 would have mixed the two accounts.** It asked for the live check with a work and a personal account, each run twice. The live test keeps the first run's folders and tokens in one file, `.tmp/intake-microsoft-live.json`, and does not note the account. A run with the second account would have asked for the first one's folders, and its lines about removals would have been worthless without the run failing.
   The line now says: finish both runs of one account, delete the file, then the other account. It also says that an access token is good for about an hour.
2. **Medium: 12.TIMPVM-6 waited for more than the brief says.** The test workspace itself was to come only after 12.TIMPVM-1 to 12.TIMPVM-4. But 12.TIMPVM-4 leaves points to 12.TIMPVM-6, among them how a personal account meets an app that is not verified, which nobody can see once publisher verification (12.TIMPVM-2) is done. The test workspace now needs 12.TIMPVM-1 only; customers still need all four.

In `docs/ARCHITECTURE.md`:

3. **Low: `quota_spent` was "the waiting went on too long".** The read still goes on then: after an hour of 429 it is tried every hour and stops after a day, or after a week of waiting in all (`wait.ts`, `run.ts`). `rate_limited` and `unavailable` now say that they end after a day.
4. **Low: too many ids to look up "stops the read".** The runner first asks for smaller pages, and stops when one row a page is still too much.
5. **Low: the default folder.** Missing were: the people of its first page may name it too, people that name several folders leave it unknown, a token from `/me/contacts/delta` goes back there only (`me` in cursor and mark), and a read of changes asks `import_home` before the walk when the mark has no default folder.
6. **Low: cursor and lookups.** Added: what the cursor of groups holds, and a looked-up person whose folder answers 404 for its name (`deleted` with `folder_gone`, or `cursor_expired` for a folder of the mark).
7. **Low: two small gaps.** `birthdayText` also takes a text that is no time. Some facts come from Microsoft's pages read while planning (origin `docs` in the report of TIMPVMS01), which the list of origins left out.

In `docs/BUILD_REPORT.md`:

8. **Low: the K6 reading before TIMPVMS08 (80.3 ms, 319.71 kB) was called TIMPV1's.** It is the row TADL of 22 December, kept in `autobuild/kpi.json`; TIMPV1 ended at 49.7 ms and 319.76 kB. The row now says so, and that the start of this branch was not measured.

No frozen contract file changed. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Checked by reading, no change

- The new section of `docs/ARCHITECTURE.md` against `connectors/types/microsoft.ts`, `microsoft-contacts-parts.ts`, `microsoft_contacts.ts`, `wait.ts` and the parts of `run.ts` it speaks of: operations, scopes, preferences, links, bounds, cells, notices, limits, the line for TIMPVW.
- `docs/BUILD_REPORT.md`: times, test counts and KIMP readings against the reports of TIMPVMS03 to TIMPVMS08 and `docs/KPI_LOG.md`. The figures were not measured again.
- `docs/HUMAN_TODO.md` against section 6 of the vendor note, the list "Not confirmed" of TIMPVMS01 and its review lines in `docs/DECISIONS.md`; the variables against `.env.example`.
- `docs/HOWTO.md` and the ids in `autobuild/FABLE_OWED.md` (`3e3fb9aa2`, `9cfa0ae61`, the two commits of TIMPVMS03).
- No document gives a fact as checked against Microsoft. The screens owed stand in the step's report with three rows.
- Against the last commit of TIMPVMS08 the files under `docs/` have added lines only; `autobuild/FABLE_OWED.md` changes the track's own line. The files named in the track's step commits are its own, the shared lists and the build's own files.

## Run

- `node tools/verify.mjs --only check`, after the last edit: exit 0, `verify: ok in 77.2 s`
- No full `pnpm verify`, as the gate note says. Nothing called Microsoft.

`autobuild/state.json` was already changed in the working tree before this review and was left as it is.
