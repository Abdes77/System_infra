# TADRS15 · [after TADS, TADM] Review 1 (Fable): the door's edit, isolation

Brief to be corrected from TADRS04. A review: it reads and reports, it changes no code. Fable at high effort; while the account's weekly Fable usage is 70 % or more, Opus at high effort with one line in `autobuild/FABLE_OWED.md`, repeated on Fable after the reset.

## Outcome

A written answer to one question: can the third argument of the fake, or the frame that uses it, change what leaves the server, show a token, or let one tenant's request pass for another's? And do the two functions of the places tell or take anything of another tenant?

## Read

- `autobuild/steps/TADR-common.md`; `C req Q41.2203 Q41.1509`
- `packages/server/src/advertising/transport/{fake,page,index}.ts` as they are, and this track's diff of them: `git diff $(git merge-base HEAD origin/main) -- packages/server/src/advertising/transport`; `packages/server/test/advertising/transport/fake.test.ts`, `page.test.ts`
- `packages/db/migrations/platform/4196_ads_capacity.sql` (and 4197, if it is there): two functions with the owner's rights that take a tenant's id and count over all tenants, their entries in `packages/server/test/isolation-inputs/platform-api.ts` and `packages/server/test/isolation/world.ts`, and their two callers in `CAP/ask.ts`
- `PS/connect.ts`, `PS/look.ts`; `P/index.ts` (what it takes from the door)
- **not** the reports of the builders

## Owns

- `autobuild/FABLE_OWED.md`

## Done when

- the report has `Reviewed on:` (the model), `Read:` (files and commit), `Findings:` (each: number, area, how serious, who repairs it; or "none"), `Looked at and found sound:` (at least eight ways tried in thought; none that touches a finding)
- **the repository is public**: for each finding file and line, the way to it step by step and the test that would show it stand under its number in `/tmp/claude-0/s/215165835495/scratchpad/private/TADRS15.md`, and in no pushed text; the report names that file
- answered one by one: outside `APP_ENV=test`; a fake that outlives its test; the id of a Page before it was checked; what a log, an error or a stored row could hold of it; `ADS_APP_RATE` through the door's index; the two looks `checkAccount` and `staysInAccount` in the frame, for managed and connected rows; a managed request without `objects`; the manager row a managed run writes; what `ads_capacity_take` and `ads_capacity_free` tell or take from another tenant
- `C tests packages/server/test/advertising/transport PS/` and `C scope TADRS15` pass

## Out of scope

- Repairs (TADRS17). Money (TADRS16).
