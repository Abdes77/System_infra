STATUS: DONE

# TADMS16d · The Page of a request: its columns, and asking for access

Every "Done when" item holds. Built in lane 5: no `save`, no full verify, nothing committed.

## Done when

- **`identity-store.test.ts`** (25 tests, pass). `replaced: every column of the Page, and no other` and `cleared: …`: a row in which every column of the Page is filled and the state is `granted`, one check per column, every other column of the row unchanged. A column whose name has `identity` or `look_asked` and no entry makes it fail (shown by taking an entry out). `writes nothing when the Page was replaced while it was read`: all four answers, asked by us or not.
- **`identity-rules.test.ts`** (56 tests, pass). The table is walked whole: 384 situations (answer, asked, ever granted, six distances of the first `none`, proved, allowed) against 18 lines, each a sentence of Q41.1231 or Q41.1232; every situation belongs to exactly one line. Two spellings of one TikTok account are one route. `lookAgainAt` one second before and after each border.
- **The two parts that need a row stand in `identity-store.test.ts`**: `none, granted, none 50 minutes later is not two reads`; `is done once in a round, also after ten starts and stops` (`open` to `leaving` and back ten times, the Page named again each time: one request).
- **A, B and A again** (the coordinator's point): `is done at most once for each change of Page: A, B and A again asks A twice`; naming the same Page again asks nobody.
- **Attack cases:** `tenant B sets, clears and notes nothing of A` (B with a request of its own and B without one); 18 wrong kinds of a TikTok identity, no Business Center of ours, a second spelling of a number at Meta and LinkedIn, any Page at Google and Microsoft; `the access of a customer who went, entered for the next one`. No case in `attacks/*.json` has this step's id (`attacks --step TADMS16d`: asked for 0).
- **`granted again is not proved again`**, in both files: withdrawn, proved once more while closed, sold, granted by the new owner: `prove`, on every later read too, until a proof later than the return. The same after our own second request and after a request that only waited.
- **`an allow ends the question`:** `page_check` while pending and on three reads of granted, then staff allow: `use`, no second `page_check`.
- **An unreadable answer between two `none`** does not restart them: `that cannot be read writes nothing, and does not begin the two reads anew`.
- **The plan's commands:** `needs tadh`, `apart` (48 files read), `contract` (5 copies), `tests` of the two files, `scope TADMS16d`, `report TADMS16d 'Rule 14:' 'Provides:'`: ok. A last run of the two files with `request.test.ts` and `free-half.test.ts`: 4 files, 181 tests, pass.
- **`autobuild/steps/phases.sh`:** typecheck, lint and check exit 0.
- **18 planted faults**, one at a time, each caught by a test and taken out again: a column forgotten in the clearing, an entry missing in the test's own list, the answer for another Page, late answers, a late request from before the Page went and came back, granted to pending, coming back is no change, open means ours, the same Page resets, a lost request not noted, an old proof vouches, an unreadable answer written, no `prove`, the borders of 60 minutes and of a day, a withdrawal forgotten, the route text, another Business Center. (The first form of "coming back is no change" was a syntax error and proved nothing; planted again rightly, `granted again is not proved again` caught it.)

Rule 14: nothing searched and no package added; these are rules and columns of our own. Used what is there: `noIdentity`, `lockRequest` and the writer of `request.ts`, `instant`, `millis`, `HOUR_MS` and `DAY_MS` of `look-times.ts`, `PLATFORM_RULES`.

Deviations:

- **An `unreadable` answer to our own request for access writes `identity_asked_at`** (and the state `asked`), against "writes nothing at all". The owner has the request even when the answer was lost; without the note it is asked again. A look that could not be read writes nothing, as the brief says.
- **`setIdentity` with the Page that stands there already clears nothing.** Else a customer who names one Page a hundred times makes us ask its owner a hundred times, and naming it again would wash off that its access was withdrawn. Only `staff` becoming `signed_in` is noted.
- **`noteAccess` writes `identity_state` and `identity_changed_at` too.** The brief does not name them there, but no other function may write them, and both are needed for `prove`. The rules are under "Provides".
- **`noteAccess` also answers false for a late answer about the same Page**: asked for before the row changed, or before a newer look.
- **One exported name the contract does not list:** `wasGranted(row)`, the fact of that name read from the columns. Whether a Page was withdrawn follows from four columns together, so it stands once, beside the table.
- `namedAs` answers `readonly string[]`, as TADR's spec has it, instead of `string[]`; a name that is not exactly one throws.
- `routeText` stands in `identity-rules.ts`, as section 7 of the contract says; its section 6, point 27, says `identity-store.ts`.
- The step is larger than the 770 lines aimed at: about 300 lines of code and 835 of tests. There is no clean cut between the table and the columns it is read from.

Also changed: packages/server/src/advertising/managed/request.ts (`write` is exported with a comment on who may use it, so that the columns and their types stand in one file; no behaviour changed)

Provides: `setIdentity`, `clearIdentity`, `noteAccess`, `noteLookAsked` (`managed/identity-store.ts`), `Access`, `AccessStep`, `accessStep`, `wasGranted`, `routeText`, `identityAllowed`, `lookAgainAt` (`managed/identity-rules.ts`)

- `setIdentity(tx, { platform, identityId, proof, now }): Promise<RequestRow>` and `clearIdentity(tx, { platform, now }): Promise<RequestRow>`. Both throw when the tenant has no request there. The caller asks `identityAllowed` first and holds the route.
- `noteAccess(tx, { platform, identityId, access, askedByUs, askedAt, now }): Promise<boolean>`. `askedAt` becomes `identity_looked_at` (and `identity_asked_at` when `askedByUs`); `now` becomes `identity_none_at` and `identity_changed_at`. The state it writes: `asked` after our request, and for a Page somebody else asked for or opened (one that waits for `page_check` is never `granted`); `granted` when we asked, or a proof was written after the last change, or it was ours before; `none` with a new `identity_changed_at` after two `none` 60 minutes apart, or at once when a Page that was granted is `pending`. A Page that comes back after that is `granted` with a new `identity_changed_at` again, so every older proof is void.
- `noteLookAsked(tx, { platform, now }): Promise<void>`
- `accessStep(facts): AccessStep`, `wasGranted(row): boolean`, `routeText(platform, identityId, namedAs?): string`, `identityAllowed(platform, text, ourCenterId): boolean`, `lookAgainAt({ lookAskedAt, openSince }): string | null` (null: at once)

For later steps (TADMS16a, 16b, 16e):

- **The order for one answer:** lock and read the row; `noteAccess` (false: drop the answer, do nothing); read the row again; `accessStep` with `askedAt`, `wasGranted(row)` and `noneAt` of the row **before**, and `provedNow` = `proofOf` of the row **after**. `look` in `identity-store.test.ts` does exactly this. With `provedNow` from the row before, a proof from while the Page was closed would open it again for a new owner.
- `ask_once`: note the request with `askedByUs: true` also when its answer was lost. An answer `not_sent` was certainly not asked and is not noted. `accessStep` does not know the platform: at TikTok nothing can be asked, so `ask_once` means the tasks `link_tiktok` and `tiktok_link` there.
- `withdrawn` is answered again on every read until it changes, so the stop, the status and the task are written so that a repetition does nothing. `page_check` too: the one open task makes it "once". After `nothing` with `identity_none_at` set, the next read is due 60 minutes after it.
- `use` speaks of access only. The first read after our own request was accepted says `use` without a proof; `identityReady` still needs `proofOf`. Later reads without a proof say `prove`, also for an account that runs and whose last proof is too old: nothing starts, nothing is stopped by it.
- After staff's `allow` the state becomes `granted` with the next read, so that read is due at once. A Page with the proof `signed_in` is not proved by that word: ask its list first, or `accessStep` says `page_check`.
- A known gap, small: a Page that was only found closed, whose request could not be sent for an hour, and that another tenant names in that time reads as "was ours" (`wasGranted`). We then do not ask by ourselves; the customer or staff press for it. No column tells the two apart.

Skipped: none.

Lines for docs/DECISIONS.md:

- TADMS16d: a customer who names Page A, then B, then A again in one round makes us ask A's owner twice, because point 18 of the TADM contract (section 6) clears `identity_asked_at` and no column remembers it. Accepted, no column is added: a test holds that it is at most once for each change of Page, and naming the same Page again is no change.
- TADMS16d: `setIdentity` with the Page that stands in the request already keeps every column; only `identity_proof` goes from `staff` to `signed_in`, never back.
- TADMS16d: our own request for access is noted in `identity_asked_at` also when its answer was lost or unreadable, so that no owner is asked twice; a look that cannot be read writes nothing.
- TADMS16d: a Page that was open to us before we asked has `identity_state` `asked`, not `granted`, until staff allow it or a sign-in proves it (Q41.1231: "`allow`: granted").
- TADMS16d: access that comes back after it was withdrawn sets `identity_changed_at` once more (Q41.1234 names it as a change), so a proof made while the Page was closed to us does not open the account for a new owner. A granted Page that is answered `pending` counts as gone at once for the proofs, because a request waits only where access is missing; the stop of the account still needs two `none`.
- TADMS16d: after a withdrawal we never ask by ourselves again, also when this round did not ask before; the customer or staff press for it (Q41.1231, "reports of unwanted requests can lock us"). The 30 days until `lost` run from the first `none` that no other answer followed, as `identity_none_at` is defined.
- TADMS16d: at Meta and LinkedIn an identity is its number without leading zeros, and at Google and Microsoft a managed account has none: `identityAllowed` refuses everything else.
- TADMS16d: whether a need is "open for more than a day" (`lookAgainAt`) is reckoned at the last look the customer asked for.

Lines for autobuild/FINDINGS.md: none.

Verify: exit 0 in 3204 s (2559 test files, 112792 tests)
