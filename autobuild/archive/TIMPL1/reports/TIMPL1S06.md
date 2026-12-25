STATUS: DONE

Independent review of the shelf of learned import profiles, done by Claude Opus at high effort by an agent that built none of the earlier steps. The code was read and attacked first; `TIMPL1S03.review.md` and `TIMPL1S04.review.md` were opened only after the findings were tested. `docs/DECISIONS.md` (the track's lines) was read during the review.

No way was found for one workspace to read, change or delete another workspace's offers, and none to publish without the permission. Eight lower findings were repaired, five things stay open and are named below.

Examined: functions. Read all four functions, the lock helper and the two check helpers, and their catalog entries: owner `erp_migrator`, `search_path = pg_catalog, platform, pg_temp`, types qualified, no dynamic SQL, execute by name for `erp_client` and `erp_admin` (helpers for `erp_admin` alone). Called as `erp_client` with null for each argument, 300,000 and 2,000,000 elements, arrays nested three deep or starting at 5, a body that is a text or JSON null, a NUL escape (refused by PostgreSQL before the function runs, 22P05), and temporary tables of the same name (the role may not make any). Every refusal by the function is a bare code; no input was found that reaches a table check. What an answer tells: whoever holds another workspace's random offer id can learn that it is taken, by the 50, 200 and 1,000 limits or a short wait; an offer that goes back to `offered` by itself tells that another workspace withdrew. Both stood in the threat model already.
Examined: way in. `erp_client` has no right on either table or any column, and may execute only the four functions that know the shelf. The K1 inputs did not swap the offering person: added, with a case for an offer in the name of another workspace's person. `rowsHolding` reads its table list from the catalog and covers all of schema `platform`.
Examined: publishing. All eight procedures refuse a role with every permission but `intake.profiles` (403), a staff user disabled while signed in, nobody, and a real support session of a workspace (401); the workspace's own API answers 404. Tried on publish: a body changed after staff saw it, unknown members (also hidden by the protocol's `meta`, and sent as a form), `__proto__` and `constructor` members, a list in another spelling, `profileId` with and without `replace`. What is stored is the parsed body; keys are checked against the newest published template version, never a draft. Doubled entries of the confirmed list are compared as a set.
Examined: what staff see. No answer holds the workspace or the person; a decoded cursor holds a time and an offer id (or a profile id). Four refused publishes wrote nothing of their input or the offer to the console. `summarizeInput` does keep a member the contract does not know, but the four changing inputs are strict, so such a call is refused before anything is written; tried as JSON, form, GET (405) and `text/plain`.
Examined: the format. 40 spellings of addresses, numbers and names went through `headerIssue`, and wrong bodies through `readLearnedBody`. Digits in black circles, Ethiopic digits, counting rods and invisible letters passed: repaired. Combining marks, joined emoji, full-width signs and Arabic digits were refused already. What still passes and rests on staff or on nobody is under "Open".
Examined: leaving. Four seeded runs of 60 changes each, two at a time, over three workspaces with one signature and three texts: offer, publish, join, replace, retire, reject, withdraw, delete a workspace. After each pair: no text without a standing offer, no published profile without an offer behind it, except after a deletion (L9); every table of schema `platform`, the staff audit included, was searched for texts that should be gone. The queue is not used by this track. Dead rows inside PostgreSQL files and backups were not examined.

Reuse: `format.ts` takes `detectColumns`, `normalizeHeader` and `loadDictionary` from `@erp/intake`; its date list is a copy that a test holds equal to the package's. No second implementation was found. Nothing new was searched for or added (the repairs are the platform's own rules).

Findings: eight repaired (all low, F1 and F2 the most relevant), five open.

| # | Weight | Finding | Repair | Test |
| --- | --- | --- | --- | --- |
| F1 | low | Letters that draw nothing (Hangul fillers) passed as part of a header: staff would confirm "name" and not see what is written beside it | `headerIssue` answers `invisible` (`packages/server/src/intake/learned/format.ts`) | `format.test.ts` `header:` and `case 38:`; `review.test.ts` `case 38:` |
| F2 | low | A header could hold a long number in digits Unicode does not call decimal | any number sign counts as a digit (same file) | `format.test.ts` `header:` |
| F3 | low | An entry of the offer's own list with a turning sign, a line break or markup was shown to staff as sent and could be confirmed | counted in `hidden`, publish refused `not_normalized` (`publish-check.ts`) | `review.test.ts` `case 38:` |
| F4 | low | The name of a profile, read by every workspace, could be invisible or hold invisible signs | refused `invalid_character` (`procedures/intake-profiles.ts`) | `procedures.test.ts` `case 38:` |
| F5 | low | The name could hold a phone number beside other words ("Anna 070-123 45 67") | refused `phone`; years and versions stay possible | `procedures.test.ts` `case 38:` |
| F6 | low | The unused name of a joining offer was not checked and stayed in the staff audit | checked when one is given | `review.test.ts` `case 37:` |
| F7 | low | Offers made and withdrawn were not limited in number (left open by S03) | at most 1,000 offers a workspace, migration `4031` | `intake-profiles-tables.test.ts` "the 1,001st offer" |
| F8 | low | A withdrawal read the whole offers table while it held the shelf's lock (left open by S03). A deletion does not: it uses the existing index on `tenant_id` | index, migration `4032` | `intake-profiles-tables.test.ts` "by an index" |

The tests of F1 to F5, F7 and F8 failed before the repair. The test of F6 was written together with its repair; it was shown to fail with the repair taken out for one run, then put back. The other new cases (gate, request forms, cursor, orders of leaving, extreme inputs) passed from the start: they add proof, they do not show a fault.

Open, also in `docs/THREAT_MODEL.md` (row `CF-8 (TIMPL1S06)`):

1. A signature is 64 hexadecimal characters staff cannot check, and the order and repeats in a body are free. A workspace's server that is made to lie could hide a text there, and confirming headers would not show it.
2. A header of ordinary words passes the format: a person's name, an address without its number, a number in words or Chinese characters, look-alike letters. Only the staff member who confirms it stops it.
3. A workspace that reads a published profile and offers the same text keeps it published after the first one withdraws (L9 as designed).
4. SQL as `erp_client` can take the shelf's advisory lock by its number, as any advisory lock of the platform. It would hold up withdrawals and publishing until its transaction ends; it reads nothing.
5. A page of 50 offers with bodies of 64 KB, sent on purpose, would keep the staff server busy for some seconds (calculated from 58 to 111 ms for one body, not measured as a page).

Attack cases changed: none changed or removed. Added: `packages/server-admin/test/intake-profiles/review.test.ts` (17 cases), three cases in `packages/server/test/isolation/intake-profiles.test.ts`, one K1 swap (the offering person), and cases in `format.test.ts`, `procedures.test.ts` and `intake-profiles-tables.test.ts`.

## Done when

- The `Examined:` lines, `Findings:` and `Attack cases changed:` stand above.
- `pnpm kpi:k1 --gate`: exit 0, "K1: 0 leaks (2562 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49)". Before this step 2,510 cases.
- `pnpm kpi:k2 --gate`: exit 0, "K2: 100% (13003 of 13003 matrix cases pass, 0 fail ...)". Run after K1, nothing beside it.
- Every finding is repaired with a test or named as open: above.
- `autobuild/FABLE_OWED.md` has the line under `## Track TIMPL1`.
- `node autobuild/steps/timpl1-checks.mjs static`: typecheck, lint and check ok. `kept TIMPL1S02 ...`: ok. `pnpm test packages/server/test/intake packages/server-admin/test/intake-profiles`: 142 passed.
- Full `pnpm verify`, after the last change of code: 64,550 tests passed, 48 skipped, none failed, 1,635 files.

Verify: exit 0
Verify time: 1710.2 s

Verify notes: the full run passed the first time; none of the failures known to come and go appeared. The machine was stopped after that run had ended; afterwards every changed code file was found older than the start of the run, and both local databases hold the final 4031 and 4032. `cross-cutting.test.ts:122` (B's branding without its logo): read, not reproduced. The likely cause is `HOST_CACHE_MS` in `packages/server/src/domain.ts`: a found workspace is kept for 2 seconds by hostname, and the test world sets B's logo directly after requests on B's host, so one answer can come from the entry without the logo and the next from the database. It is B's own data, this track did not change that code, and nothing was changed there.

Deviations:
- The repair of the database is two files. `4031_intake_profiles_fix.sql` holds the function; the index is `4032_intake_profile_offers_profile_idx.sql`, because `pnpm check` wants an index on an existing table built `concurrently` and such a file holds one statement outside a transaction. Both are in the design's block 4030 to 4039.
- `packages/server` exports `headerSchema` too, for the staff side's check of F3.

For S07: the track now has three platform migrations (4030, 4031, 4032), while its brief speaks of one additive migration (4030). `docs/ARCHITECTURE.md` should name the limit of 1,000 offers and the code `invisible`.

Skipped: none.
Frozen files changed: none.
Deleted files: none.
