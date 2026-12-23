# TAS5S11r · Procedure screens.sharedGet, and clause 5.7

## Outcome

Any signed-in member of the workspace who has the link gets the screen cut to what **they** may see, the typed title, the
sender's name and the number of parts that are missing for them. No value of a record, no caption, no text and no typed filter value of the sender.
Everybody else gets the same `NOT_FOUND`. The rule becomes clause 5.7 of the permission contract.

## Read

- `packages/server/src/assistant/screens.ts` (`trimScreen`; from TAS10, merged with TAS5S10r), `packages/server/src/share/store.ts` (`openableShare`, `noteOpen`), `packages/server/src/procedures/screens-shared.ts`
- `docs/design/part-46.md`: D15, D16, cases 4, 12 and 18 of section 5.2, and the text of clause 5.7 in section 6
- `docs/contracts/permissions.md` section 5 (lines 77 to 85); `docs/HOWTO.md` "How to change a frozen contract" (line 374)
- `packages/server/src/notifications/people.ts` (`listPeople`: names, never an e-mail address)
- `packages/server/test/procedures/support.ts` (`limited` never sees a deal's amount, `mover`), `packages/server/test/permissions/support.ts` lines 60 to 110

## Owns

- `packages/server/src/share/open.ts` (new), `contract/screens-shared.ts`, `procedures/screens-shared.ts`, the row in `docs/ARCHITECTURE.md` section 10, `billing-stage/matrix.test.ts` (`reads`), `isolation-inputs/screens-shared.ts`
- `docs/contracts/permissions.md` (clause 5.7 only), `tools/contract-frozen.json` (written by `pnpm contract:record`), the `- CONTRACT` line in `docs/DECISIONS.md`
- `packages/server/test/share/shared-get.test.ts` (new)

## Do not change

- TAS10's files (as TAS5S10r), any other clause, any file under `test/contract`.

## Interfaces

```ts
sharedGet: effect 'read', input { id: string (≤ 100) }
  -> { title: string; owner: { id: string; name: string }; mine: boolean; screen: ScreenDoc | null; removed: number; expiresAt: string }
// share/open.ts: everything between the row and the answer; the 5,000 viewers of TAS5S13r call this same function
export function openShared(ctx: ScreenContext, screen: Json, mine: boolean): Promise<{ screen: ScreenDoc | null; removed: number }>;
```

- `openableShare` first; null is `NOT_FOUND`: unknown, no UUID, another tenant's, a copy, expired, taken back, the owner no longer a member. One answer for all, the same body. A revocation counts for the next request: nothing is cached on the server.
- For anybody but the owner `trimScreen(ctx, screen, { dropText: true })`; for the owner without `dropText` (their own words, but cut to what they may see **today**). The `title` in the answer is the one typed when sharing, else the catalog text; the screen's own `title` is `''` for others.
- A stored screen that no longer has the right shape is `{ screen: null, removed: 1 }`, never a 500.
- The feature `assistant.screens` off: `NOT_FOUND`. A support session may open like the member it acts for. In a preview the context is the preview's, which never allows more than the person's own. Outside the workspace's allowed networks the request path refuses before the handler (tenancy.md 6.2), also with the link from a mail; nothing is added here.
- `noteOpen` for everybody but the owner, after the answer is made; a failure of it is logged by code and does not spoil the answer. In the read-only stage of an unpaid workspace a `read` still answers.
- `owner.name` through `listPeople`; no name is `''`, never the address.
- **Clause**, after the last clause of section 5, numbered 5.7 also when 5.6 is not on this branch (5.5 is there; 5.6 comes from TAS8; say so in the record line), word for word: "- **5.7** A shared screen holds references. Its viewer gets only blocks and fields their own policy allows, read through their own store, and no title, caption, text or typed filter value written for the sender." Then `pnpm contract:record`; fill in clause, reason and `review: autobuild/reports/TAS5S11r.review.md`.
- **For the reviewer**: this step changes a frozen file. Your report must hold the full path `docs/contracts/permissions.md`.

## Done when

- `pnpm test packages/server/test/share/shared-get.test.ts` passes through `testApp()`: `describe('screens.sharedGet')`, at least 14 tests (owner and colleague; the missing number; all gone gives `null`; no key beyond the ones above; opened twice a day one audit row, the owner none; a role changed between two calls; the title without a typed one; the seven ways to `NOT_FOUND`, with equal bodies);
  `describe('TAS5 case 4')`, at least 3 (tenant B's member with A's id; A's colleague gets only their own view; `sharedRevoke` with a colleague's id);
  `describe('TAS5 case 12')`, at least 4 (a colleague without the type, without a field, with a filter on a hidden field: the part is missing, the number is said, and neither the value nor the field's id nor its name is anywhere in the answer's text);
  `describe('TAS5 case 18')`, at least 4 (a list sorted by a hidden field; a marker word in the screen's title, a caption, a section title, a tab label, a language key, a text filter, a number and a money filter: nowhere in the answer).
- `node tools/checks/frozen.mjs` passes; `pnpm test packages/api-contract/test packages/server/test/billing-stage` passes.
- `pnpm kpi:k1 --gate` (swap of `sharedScreenId`: `NOT_FOUND`, nothing of B) and `pnpm kpi:k2 --gate` pass.
- The report has `Rows for TAS8:` (`screens.sharedGet`, `read`, no grounds) and `UI deferred:` (the page `/shared/<id>`: signed in as everywhere, draws `AnswerScreen`, says how many parts are missing, nothing outside the workspace).
- `pnpm verify` exits 0 (last section).

## Out of scope

- The page (deferred), the 5,000 generated viewers (S13), the job (S12).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- The only frozen file you change is `docs/contracts/permissions.md`, clause 5.7, with its record line. No migration, no new dependency.
- **TAS10's files are its own** (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`): used, never changed. Where a name differs from this brief, the code wins and the report says so.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S11r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes 35 to 45 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone more than 5 minutes after the last run (it clears what earlier runs left), then all of it again; neither file nor limit changes. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
