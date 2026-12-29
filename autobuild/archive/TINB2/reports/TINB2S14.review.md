# TINB2S14 · Review

## Second pass: why the checks failed

The first review corrected sentences inside lines that TINB2S14 had already committed, so
`git diff --numstat HEAD` counted 7 removed lines in four documents, which the last "Done when" item
forbids. No report of that review was in the working tree. I put the committed lines back
word for word and wrote each correction again as an added line beside its sentence. Every correction
was compared with the code first; all were valid and all are kept.

## Problems found and what was added

All are inaccuracies in documents; none is a defect of the code.

1. Low. `docs/ARCHITECTURE.md`, the Meta route: the text said every part needs an `active` or `error`
   channel. An account change only needs a WhatsApp channel behind the `whatsapp_account` route; a
   revoked access then moves only `active` and `error` channels (`routes/inbox-hooks.ts`,
   `inbox/signals.ts`).
2. Low. `docs/ARCHITECTURE.md`, the website chat: missing that an upload start counts as a message and
   that the open-route limiter allows 20 session calls a minute per address
   (`inbox/widget/service.ts`, `middleware/route-limiter.ts`).
3. Low. `docs/HOWTO.md`, "Connect a Meta channel", step 5: `inbox_route_taken` has more causes than
   "another workspace holds it" (`claimRoute`, `claimAccountRoute` and `pairIssues` in
   `inbox/channels/store.ts`).
4. Low. `docs/HUMAN_TODO.md` 9.TINB2-2: said all three variables are needed or every delivery is
   refused. The added lines say what each does; `META_APP_ID` refuses nothing.
5. Medium. `docs/RUNBOOK.md`, revoked token: when the app was removed from the business account, a new
   token alone does not bring the webhooks back; the account must be subscribed to the app again. This
   describes Meta's side and could not be tried here.
6. Low. `docs/RUNBOOK.md`, unverified channel: `send_failed` and `rate_limited` are codes of a refused
   call, not a `state`; a taken address answers `state` `taken` (`verifyChannel`).

Because lines may only be added, the original sentences of 1, 3 and 4 still stand, each with its
correction directly after it.

## Checked

- The step's diff only adds lines to the documents; no other track's text, code, test or frozen file
  changed.
- Against the code in this pass: the Meta route's lookup and status rules, the account signals, the
  route claims, the verification states, the limits, and the migration file names 3610 to 3617.
- `THIRD_PARTY.md` has rows for the ported Meta, WhatsApp, Messenger and widget files. I read the row
  list; I did not compare it with the source repository file by file.
- The KPI figures in `docs/BUILD_REPORT.md` were not compared again with TINB2S13b in this pass.

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm test packages/api-contract/test/contract.test.ts`: 18 passed.
- `node tools/checks/report.mjs --extras`, `owner-docs.mjs`, `findings.mjs --report`,
  `pnpm check:licences`: ok.
- The two heading checks and the four name checks: ok.
- `git diff --numstat HEAD` on the five documents: ARCHITECTURE 4/0, HOWTO 1/0, HUMAN_TODO 3/0,
  RUNBOOK 5/0, BUILD_REPORT unchanged; the failed check now exits 0.
- Full `pnpm verify` was not run: the brief replaces it with the three parts above (documents only).
