# TADMS16d · The Page of a request: its columns, and asking for access

- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1230, Q41.1231, Q41.1232, Q41.1233. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1230
  Q41.1231 Q41.1232 Q41.1233`.
- Beside: wave 1 (contract section 6, point 29)

## Outcome

The columns of a request's Page are set, replaced and cleared by one function each, and what to do after each answer about our
access is a table that asks a stranger at most once.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.10 6.17
  6.18 6.22 6.27 6.29 6.34 7.identity-rules 8`
- `packages/db/migrations/tenant/4120_ads_managed.sql` (`ads_account_requests`, the check `identity_absent`)
- `packages/server/src/advertising/managed/request.ts` (`RequestRow`, `lockRequest`, `beginAgain`)
- `packages/server/test/advertising/managed/{support.ts,attacks/pages.json}`; `packages/ads-wire-tiktok/src/identities.ts`
  (`readIdentity`, only to read: the text of an identity)

## Owns

- `packages/server/src/advertising/managed/{identity-store,identity-rules}.ts`
- `packages/server/test/advertising/managed/{identity-store,identity-rules}.test.ts`

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- `identity-store.ts` is the one place that writes identity columns of a request: `setIdentity`, `clearIdentity`, `noteAccess`,
  `noteLookAsked`, in the caller's transaction on the locked row. The first two write **every** column of contract section 6,
  point 18, `identity_state` and `identity_proof` among them. `noteAccess` writes only `where identity_id =` the id that was
  asked for, sets `identity_looked_at` on every **whole** read, sets `identity_none_at` on the first `none` and clears it on
  `pending` and `granted`; an `unreadable` answer writes nothing at all, so that an outage does not begin the two reads anew.
  `noteLookAsked` sets `look_asked_at`.
- `routeText(platform, identityId)` (contract section 6, point 27): at TikTok the bare id, the others the id as it is. A
  binding's `namedAs` comes later as an optional argument.
- `identityAllowed(platform, text, ourCenterId)`: at TikTok only `BC_AUTH_TT:<id>:<our Business Center>`; `TT_USER`,
  `CUSTOMIZED_USER`, another center, a part too many, a space or another case of letters are refused (contract section 6, point
  34). The form is written once more here, because the server does not import a wire.
- `accessStep(facts)`: Q41.1231 and Q41.1232 as data. Facts: the answer, whether **this round** asked (`askedAt`),
  **`provedNow`** (a proof by `proofOf` that is later than `identity_changed_at`: never "there was a proof once"),
  `staffAllowed` (their answer stands for this very Page), the first `none` and `now`. `granted` after it was withdrawn:
  `prove`, and only a proof that is new makes it `use`. `granted` or `pending` before we asked and not proved: `page_check`
  **once**; after staff's `allow` it is `use`. Two reads that say `none`, 60 minutes apart: `withdrawn`; 30 days: `lost`. An
  unreadable answer: `nothing`.
- The route, the tasks and the stop are the caller's (TADMS16a): the answer names them, nothing here calls them.
- `lookAgainAt(facts)`, pure: 5 minutes after the last look that was asked for, 60 minutes when the need has been open for more
  than a day (TADMS16e).

## Done when

- `identity-store.test.ts`: `setIdentity` and `clearIdentity` on a row in which every column of the Page is filled and the state
  is `granted`, one check per column; a column added later without an entry makes the test fail; a Page replaced while its
  access is read: the old answer writes nothing
- `identity-rules.test.ts`: the table walked whole, every pair of answer and state; `none`, `granted`, `none` 50 minutes later
  is not "two reads"; asked once in a round, also after ten starts and stops; two spellings of one TikTok account are one route;
  `lookAgainAt` one second before and after each border
- attack cases: tenant B sets, clears and notes nothing of A; every kind of identity a managed account may not have; the access
  of a customer who went, entered for the next one
- `granted again is not proved again`: withdrawn, granted by a new owner: `prove`, never `use`; `an allow ends the question`: a
  Page granted before we asked, staff allow: `use`, and no second `page_check`; an unreadable answer between two `none` does not
  restart them
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/identity-store.test.ts
  packages/server/test/advertising/managed/identity-rules.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS16d` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS16d --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS16d` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Claiming routes, asking the platform, the procedures (TADMS16a); proofs (TADMS16c, TADMS16b).

## Review

By an agent that did not see the work, on Opus at high effort. Bring the proof or the access of one Page to another by any order
of set, clear, note and a new round. Walk the table against Q41.1231 sentence by sentence. A reviewer does not run the full
`pnpm verify` (contract section 1).
