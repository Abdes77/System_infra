# TUI26S01b · The sweep and the notices in the database

Depends on: TUI26S01a. The spec is `autobuild/SPEC.md`; its decisions D1 to D12 are not reopened here. Protect the paying customer first: a wrong shut is worse than a day of free access.

## Outcome

The sweep stores an ended workspace as shut, each notice of an end is claimed once and by one region, the ends that Stripe has to be asked about are handed out in small portions, and a closed workspace gets no payment page any more.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S01a, S01b (this step ends it). The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S01b: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S01b.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.

## Read

- autobuild/SPEC.md: D1, D3, D5 to D10; the closing block of autobuild/reports/TUI26S01a.md
- packages/db/migrations/platform: 0644:15-260; in 3110 only `billing_notices_claim_region` (100-255); in 5980 only `billing_checkout_store`; packages/server-admin/src/tenant-lock.ts
- docs/HOWTO.md: "How to add a notice kind", "How to add a definer function", "How to change a frozen contract"
- packages/db/test/platform/billing-notices.test.ts (a sweep)

## Owns

- packages/db/migrations/platform/5991_*.sql, 5992_*.sql; packages/db/src/{platform-api,contract}.ts and packages/db/src/schema/platform.ts; packages/db/test/**
- docs/contracts/tenancy.md; tools/contract-frozen.json (by `pnpm contract:record`); docs/DECISIONS.md, new lines at its end only
- packages/server-admin/src/lifecycle/export.ts, only for a new column; packages/server/test/isolation-inputs/platform-api.ts

## Do not change

- 5990 and everything before it: a proven fault there is `STATUS: BLOCKED` with the failing case. Product code of the servers. The TypeScript list `BILLING_NOTICE_KINDS` (S02b, with the mails: until then the job leaves unknown kinds alone, as an old server does).

## Interfaces

Wrapper, grants, isolation input and contract line as in S01a.

- **5991.** Kinds `ending`, `ended`. New bodies of `billing_advance`, `billing_notices_claim`, `billing_notices_claim_region`, with the same columns: an ended workspace is a candidate; its stored state becomes `shut` since the open-until day; the sweep never sets it `closed`. Keys by UTC day: `ending:<planned end>` (paid subscription only), `ending:<last paid day>:held`, `ending:<last paid day>:open:<open-until day>`, `ended:<open-until day>` in place of `shut:<day>`. No `payment_failed` where rule (5) decides; no `closed` while a deletion of the tenant is past its line (the condition of `removalBegunSql`, `lifecycle/operations.ts:374`). Debts and trials keep kinds, keys and order.
- Column `platform.billing_notices.names_day` (timestamptz, null): the first claim of a `...:held` key writes the UTC day 15 days on, a repeat leaves it. `platform_api.billing_notice_day(p_tenant_id, p_key)` answers it. Reason: a repeated mail with another day has the same key and another text, which the mail service refuses (409).
- `platform_api.billing_end_told(p_tenant_id, p_until)`: turns `infinity` into `p_until`, never less than 14 days from now; any other hold stays; marks the `...:open:` key of the day that stands as sent. Answers that day.
- `platform_api.billing_ends_to_check(p_region, p_limit)`: `tenant_id, stripe_subscription_id, planned_end, report` of the rows of D5 (a) and (b), only tenants the region serves, the longest not asked first; it notes `first_asked_at`, `asked_at` as it hands out, (b) once a day. `report`: true at most once a day, for a row without an answer for more than a day.
- `platform_api.billing_end_answered(p_stripe_subscription_id)`: notes `answered_at`, nothing else.
- **5992.** `billing_checkout_store` answers false for a workspace whose status is `closed`, under a lock that a deletion's line waits for (`tenant-lock.ts`, order 1 before 2); forgetting a session (null, null) still works.

## Done when

- every check of the step passes, the slow files and `kpi:k1 --gate` among them
- `ended-sweep.test.ts` (packages/db): each key claimed once and by one region; staff's date after three failed sends brings the notice anew; a `told` day is not claimed again; an old server's claim comes again after an hour; `names_day` is the same after a repeat across midnight
- the same file: the two sorts of `billing_ends_to_check`; 300 rows come in turns, none twice before each had its turn; `report` once a day and not for a row that was answered; a write of `billing_end_checks` leaves the token of the subscription as it was
- an ended workspace is stored `shut` once, never `closed`; bought again: `active`; a debt and a card-less trial move and are told as before
- a checkout for a closed workspace is refused, also while the closing is not committed yet; forgetting works
- `ended-cost.test.ts`: `billing_advance` and the claim take at most 1.5 times what the bodies of 0644 and 3110 take in the same run; the figures stand in the report
- the record lines of the frozen files stand at the end of docs/DECISIONS.md, review `autobuild/reports/TUI26S01b.review.md`

## Out of scope

- Mails and Stripe calls (S02a, S02b), pages, the lifecycle.
