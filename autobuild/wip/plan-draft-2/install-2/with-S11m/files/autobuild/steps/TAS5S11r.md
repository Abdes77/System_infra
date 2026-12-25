# TAS5S11r · Procedure screens.sharedGet, and clause 5.7

## Outcome

Any member of the workspace who is signed in, a person and never an API key, and has the link gets the screen cut to what **they** may see, the typed title, the
sender's name and the number of parts that are missing for them. No value of a record, no caption, no text and no typed filter value of the sender.
Everybody else gets the same `NOT_FOUND`. The rule becomes clause 5.7 of the permission contract.

## Read

- **First, when `autobuild/failed/TAS5S11r.patch` exists**: it is this step's own earlier work, taken out only because `packages/records` is protected here. Read it whole, then apply it without what TAS5S11m has done since: `git apply --exclude=packages/records/test/owner/callers.test.ts --exclude=packages/server/src/share/store.ts --exclude=autobuild/kpi.json autobuild/failed/TAS5S11r.patch`
  (when the patch changes more of `store.ts` than the four comparisons and their comment, bring that over by hand). Then check it against this brief as if somebody else had written it, and run every test and the full verify again: nothing of the earlier try counts as proven. The patch never holds `docs/DECISIONS.md`: the lines of the earlier try are in `autobuild/failed/TAS5S11r.decisions.txt` when the track session kept them. Take them over where they still fit, without the one about `callers.test.ts` (TAS5S11m closed that), and let `pnpm contract:record` print the `- CONTRACT` line anew. Without the file, build from here
- `packages/server/src/assistant/screens.ts` (`trimScreen`, from TAS10; an error of the store is thrown on, not turned into an empty screen), `packages/server/src/share/store.ts` (`openableShare`, `noteOpen`), `packages/server/src/procedures/screens-shared.ts`
- `docs/design/part-46.md`: D15, D16, cases 4, 12 and 18 of section 5.2, and the text of clause 5.7 in section 6
- `docs/contracts/permissions.md` section 5 (lines 80 to 97); `docs/contracts/tenancy.md` 6.2, 6.8, 6.9; `docs/HOWTO.md` "How to change a frozen contract" (line 406)
- `packages/server/src/notifications/people.ts` (`listPeople`: names, never an e-mail address)
- `packages/server/test/procedures/support.ts` (`limited` never sees a deal's amount, `mover`), `packages/server/test/permissions/support.ts` lines 60 to 110; `packages/server/test/api-keys/support.ts` (`keyFor`, `v1`), `packages/server/test/sso/session.test.ts` lines 121 to 160 (`createSsoSession`), `packages/server/test/assistant/screens-review.test.ts` (a member with a field only the policy hides)

## Owns

- `packages/server/src/share/open.ts` (new), `contract/screens-shared.ts`, `procedures/screens-shared.ts`, the rows in `docs/ARCHITECTURE.md` section 10 (the test reads feature and lock exemption from the first cell, so `sharedRevoke` gets a row of its own, `` `screens` (lock-exempt) ``, as `apiKeys` `list`, `revoke`; `sharedGet` goes into the row of `assistant.share`), `billing-stage/matrix.test.ts` (`reads`), `isolation-inputs/screens-shared.ts`
- `docs/contracts/permissions.md` (clause 5.7 only), `tools/contract-frozen.json` (written by `pnpm contract:record`), the `- CONTRACT` line in `docs/DECISIONS.md`
- `packages/server/test/share/shared-get.test.ts` (new); `packages/server/test/share/procedures.test.ts` (`describe('screens.sharedRevoke')` only)

## Do not change

- TAS10's files (as TAS5S10r), any other clause, any file under `test/contract`.

## Interfaces

```ts
sharedGet: effect 'read', input { id: string (≤ 100) }
  -> { title: string; owner: { id: string; name: string }; mine: boolean; screen: ScreenDoc | null; removed: number; expiresAt: string }
// share/open.ts: everything between the row and the answer; the 5,000 viewers of TAS5S13r call this same function
export function openShared(ctx: ScreenContext, screen: Json, mine: boolean): Promise<{ screen: ScreenDoc | null; removed: number }>;
```

- **Who counts as a signed-in member** (nobody of a customer portal: a portal user is no member and has an API of its own): a person with a session of this workspace who is a member now, whatever way they signed in, company sign-on included (tenancy.md 6.9). The request path asks that before the
  handler (`tenantContext(context)`, never `accessContext`). No address is looked at: not the one a mail went to, not one a company's directory names; a forwarded link opens for any member and for nobody else. No `publicApi`: a key has a role and
  no person, so `/api/v1/screens/sharedGet` is the 404 of an unknown path and `/api/rpc` takes no key (6.8).
- Somebody the company's directory takes out is no member from then on: their sessions end, and the links they shared are `NOT_FOUND`. Made a member again, what is left of the 90 days counts again (`openableShare` asks for the membership of now).
- `openableShare` first; null is `NOT_FOUND`: unknown, no UUID, another tenant's, a copy, expired, taken back, the owner no longer a member. One answer for all, the same body. A revocation counts for the next request: nothing is cached on the server.
- For anybody but the owner `trimScreen(ctx, screen, { dropText: true })`; for the owner without `dropText` (their own words, but cut to what they may see **today**). The `title` in the answer is the one typed when sharing, else the catalog text; the screen's own `title` is `''` for others.
- A stored screen that no longer has the right shape is `{ screen: null, removed: 1 }`, never a 500.
- The feature `assistant.screens` off: `NOT_FOUND`. A support session may open like the member it acts for. In a preview the context is the preview's, which never allows more than the person's own. Outside the workspace's allowed networks the request path refuses before the handler (tenancy.md 6.2), also with the link from a mail; nothing is added here.
- `noteOpen` for everybody but the owner, after the answer is made and **awaited** inside a `try` of its own (a promise left to itself is a lint error and is lost when the process stops); a failure of it is logged by code and does not spoil the answer. It does not need sign-in's `afterAnswer`. In the read-only stage of an unpaid workspace a `read` still answers.
- `mapped` stands in `packages/server/src/store-errors.ts` since the merge of main (`procedures/records.ts` passes it on, so the import of today holds).
- `owner.name` through `listPeople`; no name is `''`, never the address.
- **Clause**, after the last clause of section 5, numbered 5.7 (5.6 is there: main has it for the device copy without a connection, so the clause the design numbers 5.6 for TAS8 takes a later number; say so in the record line), word for word: "- **5.7** A shared screen holds references. Its viewer gets only blocks and fields their own policy allows, read through their own store, and no title, caption, text or typed filter value written for the sender." Then `pnpm contract:record`; fill in clause, reason and `review: autobuild/reports/TAS5S11r.review.md`.
- **Taking back works in an unpaid workspace too** (finding S1 of 24 December 2026: in the stage `restricted` links go on opening, and `sharedRevoke` answered `TENANT_READ_ONLY`, against "taken back at once" of `autobuild/SPEC.md`). `sharedRevoke` becomes `{ ...sharing, feature: 'core', lockExempt: true, effect: 'change' }`, as `apiKeys.revoke`
  (`contract/api-keys.ts`) and `offline.deviceRevoke`: the feature `core` because the features of lock-exempt procedures stay on in a read-only plan, and `assistant.share` must not (`LOCK_EXEMPT_FEATURES` stays without it). Scope, input, answer, the refusals to a preview and a support session and the one `NOT_FOUND` for what is not one's own stay. So the case "is NOT_FOUND without the feature, and the share stays" states the opposite from now on: taken back also without `assistant.share`; say so in the report.
  The comment of `sharedScreenStateSchema` says of `rights_changed` "the copy was not sent"; it becomes "stopped, because the sender's rights or the set-up of the workspace changed; some mails may be out".
  Only taking back is freed: `share`, `sharedGet` and `sharedList` keep `assistant.share` and get no `lockExempt`.
- Two lines for `docs/DECISIONS.md`: "`screens.sharedRevoke` is `lockExempt` and names the feature `core`: a link must be stoppable in a read-only or shut workspace and after `assistant.share` is off; sharing, opening and listing keep the feature." and "a repeated `screens.share` is checked anew before the command is looked up, so somebody who lost the right in between is refused although the first share stands (`share.test.ts` pins it): a refusal tells nothing, and an answer from the log would tell somebody without the right that the share exists; the share itself stands in their list."
- **For the reviewer**: this step changes a frozen file. Your report must hold the full path `docs/contracts/permissions.md`.

## Done when

- `pnpm test packages/server/test/share/shared-get.test.ts` passes through `testApp()`: `describe('screens.sharedGet')`, at least 17 tests (owner and colleague; **who may open** (three): a good API key of a role that may read everything gets 404 on `/api/v1/screens/sharedGet` and 401 on `/api/rpc`, no word of the share and no opening noted; a colleague signed in by company sign-on (`createSsoSession`) gets what they would get after any other sign-in; the owner taken out by the directory (`removeOrganizationMember` with `signin_sessions_end_in_tenant`, as `scim/provision.ts` does): `NOT_FOUND` for a colleague, 401 for their own old session; the missing number; all gone gives `null`; no key beyond the ones above; opened twice a day one audit row, the owner none; a role changed between two calls; the title without a typed one; the seven ways to `NOT_FOUND`, with equal bodies);
  `describe('TAS5 case 4')`, at least 3 (tenant B's member with A's id; A's colleague gets only their own view; `sharedRevoke` with a colleague's id);
  `describe('TAS5 case 12')`, at least 4 (a colleague without the type, without a field, with a filter on a hidden field, and with a field only the policy hides: the part is missing, the number is said, and neither the value nor the field's id nor its name is anywhere in the answer's text);
  `describe('TAS5 case 18')`, at least 4 (a list sorted by a hidden field; a marker word in the screen's title, a caption, a section title, a tab label, a language key, a text filter, a number and a money filter: nowhere in the answer).
- `describe('screens.sharedRevoke')`, at least 9 tests: in the stage `restricted` a link is taken back with 200 and no longer opens, and `screens.share` is still refused there; without the feature it is taken back; a colleague's id is `NOT_FOUND` in both. `LOCK_EXEMPT_FEATURES` does not hold `assistant.share`.
- `node tools/checks/frozen.mjs` passes; `pnpm test packages/api-contract/test packages/server/test/billing-stage packages/server/test/api-keys` passes.
- `pnpm kpi:k1 --gate` (swap of `sharedScreenId`: `NOT_FOUND`, nothing of B) and `pnpm kpi:k2 --gate` pass.
- The report has `Rows for TAS8:` (`screens.sharedGet`, `read`, no grounds) and `UI deferred:` (the page `/shared/<id>`: signed in as everywhere, draws `AnswerScreen`, says how many parts are missing, nothing outside the workspace).
- `pnpm verify` exits 0 (last section).

## Out of scope

- The page (deferred), the 5,000 generated viewers (S13), the job (S12).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences) but for this: rule 16 says since 23 December 2026 that a feature's screens are built with it. The three screens of this track are in none of these steps (`apps` and `e2e` are protected; `autobuild/SPEC.md`, "Screens for later"): build no screen and no browser test, and say under `UI deferred:` what the screen must do. Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- The only frozen file you change is `docs/contracts/permissions.md`, clause 5.7, with its record line. No migration, no new dependency.
- **TAS10's files are its own** (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`): used, never changed. Where a name differs from this brief, the code wins and the report says so.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) is built at the same time and is not in this branch; TAS9 is (`packages/server/src/assistant/files/**`, all named `assistant-files`): touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`, since the merge of main b069e2035): await it, or write `void` with the reason.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S11r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes 40 to 50 minutes (45 and 47 at the merge of main): in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
