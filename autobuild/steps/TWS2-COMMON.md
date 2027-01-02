# TWS2: what holds for every step

Read this once, then your brief.

**Existing code only.** The door (`packages/server/src/sites/door/`), entries (`sites/entries/`), outcomes, visitor, the schedule's four functions (`schedule/booking-callers.ts`), the answer pages and the part `form` are there. No second way to draw a page, count strangers, remember a sending, make a token or write a booking. The form of TWS8 (`sites/entries/form.ts`, `place.ts`, `answer-page.ts`, `refusal-page.ts`, `packages/site/src/parts/form/`, `test/sites/entries/form-support.ts`) is the pattern.

**Invariants**
1. The tenant comes from the host table (`LiveSite`), never from the request. Every public `POST` passes `openDoor`; what it writes beyond that is capped by `countDoor`.
2. The cookie holds 32 random bytes (`newVisitorToken`) and nothing else ever does. What the schedule gets is a token derived from it for this one site (`siteToken`, S01), since offers and holds are kept a tenant and not a site. Only hashes are stored, and the hash leaves the database through no API: `site_entries.reference` holds it, the procedures that read entries give a booking's slot alone. Token, hash, name, e-mail, phone, note, landing address and visitor id stand in no audit row, event, log line, error, header or query. **The one exception** is what the record store writes itself for the booking and the lead (its audit row, history and search index), as `test/sites/entries/erase-leaves.test.ts` lists it for leads.
3. "Unknown", "not yours" and "of another site" are one answer, the same bytes.
4. Every booking is made with a command of the server's own, the entry's id, so that whoever comes later (a repeat, a job) finds what was made, whatever its time and state are by then. What a visitor sends is never a command.
5. Order of locks: that of the head of `sites/entries/store.ts`. No transaction is open while `bookOffered` runs; it opens its own.
6. The website's process has 2 s a statement, 3 connections a tenant (`apps/site/server/index.ts`). A database that gives no answer is "try again", never "booked" and never "not booked".
7. `site.features` is a Set of `LiveSite`; the schedule's caller gets `[...site.features]`. Without `schedule.core` the part shows the ways to reach the company.
8. Every answer here is `no-store`; no kept page holds a ticket, a time or a cookie.

**How you work**
- Your own experiments use `erp_test`, never `erp_dev`. `pg_ctlcluster 16 main start` first. Made-up people under `.example.test`; no mail leaves, nothing goes online, nothing is bought.
- Run `bash autobuild/handoff/TWS2/static.sh` for typecheck, lint and check side by side (never one after the other), then your tests, alone. Separate groups of tests may run at the same time, at most two heavy things at once. A command longer than ten minutes is started detached with its output in `.tmp/`.
- You run every test you wrote and every test file that names what you changed (`git grep -l <name> -- '*.test.ts*'`). Never a whole `pnpm verify`; the whole run is GitHub's.
- A new process-wide change in a test needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite").
- Never loosen, skip or raise a test, a check or a limit. A refused command stays refused: say so under `Refused:`.
- docs/DECISIONS.md: only new lines at its end, each beginning `- <step id>: `.
- The report `autobuild/reports/<step id>.md` begins with `STATUS: DONE` or `STATUS: BLOCKED` and has lines beginning `Used:`, `Deviations:`, `Refused:`, `Other tracks' files:` and `For the track session:`.
- **The repository is public.** A way past a limit that is still open goes into no file, test name or commit: write `One point for the track session, told in the final message` and tell it there.
- Do not commit or push. Stop every server you start. Take every planted fault out again.

**For a reviewer**: you did not see the work and try to break it. Plant at least six faults in the step's own guards and see a test go red for each; a green one is a missing test, which you add. List what you ran and what you only read. If you change anything outside autobuild/ and docs/, say so in the first lines of `autobuild/reports/<step id>.review.md`.
