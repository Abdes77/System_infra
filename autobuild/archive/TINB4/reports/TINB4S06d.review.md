# Review of TINB4S06d

Six problems found and fixed. Behavioural fixes 1 to 5 have cases in `cannot-answer.test.ts`; run against the reviewed code, those cases are red.

Verify: exit 0 in 1622 s

**On the order of reading:** the brief says not to open the builder's report before my own findings are written down. I asked for it together with the brief, before I had read that line, and saw its beginning (status, verify time, how many tests were red before). I read no more of it until my findings below were noted.

## Found and changed

1. **Medium (named in the brief): a repeated stop word told staff.** The job now reads the message its event names (else the unanswered ones, the newest 20). A text that is only a stop or start word (`optOutWordOf`) tells nobody, whatever else waits. `reply/claim.ts`, `reply/job.ts`.
2. **High: an emergency followed at once by "STOP" reached nobody.** The first stop word marks earlier unanswered messages handled. If it came before the model was asked, or while a working model answered, the writer got the opt-out confirmation and staff heard nothing. The ingest's event now carries `unanswered: true` and the job tells staff (`opted_out`), unless they heard of the limit or the failure in that conversation within the hour, or a hold is on. `handoff/opt-out.ts`, `reply/job.ts`. The text of `opted_out` no longer says "wrote again".
3. **Medium: an unapproved notice draft silenced the notice for good.** After a channel went from `draft` to `auto`, the old draft still counted as said. A draft now counts only while the channel drafts. `reply/cannot-answer.ts`.
4. **Medium: approving a notice draft marked the customer's message answered**, against outcome 3. An unedited one now leaves it unanswered; an edited one is the member's own answer. `ai/drafts.ts` (outside "Owns", needed for the outcome).
5. **Low: in draft mode the closing message was drafted again for every message** once a notice draft stood beside it. Now once. `reply/cannot-answer.ts`.
6. **Low: `docs/RUNBOOK.md` contradicted itself** on whether a message past the limit counts as handled. Corrected.

Lines added to `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`. `pnpm kpi:ai` added its rows to `docs/KPI_LOG.md`.

## The test file and its 20 s limit

With my cases the file took 22.6 s in a full verify, over the plan's limit. Nearly all of it is waiting for the database, so I changed how it runs:

- The two causes run side by side where they share office hours. This turns 12 cases into 6, and two into one for draft mode and for the full channel; both causes are still asserted in each.
- Some first messages are stored before the tests, and state is read for one conversation instead of the whole tenant.
- The builder's opted-out case and mine for repeated stop words are one case now.

No assertion was dropped. The file went from 46 to 41 tests and takes 18.8 s in the full verify, still close to the limit.

## The brief's questions

- **Can a customer hear nothing?** Yes, in these cases:
  - a member or the AI's own handover holds the conversation, so also every later message after an office-hours failure, until a member gives it back (as before);
  - the writer opted out, or no model is ready (as the brief sets);
  - the channel's daily send limit is reached, or sending the notice itself fails;
  - the process dies between the row and the record of the notice on the last attempt in office hours. Staff are told; the sweeper drops the notice. Not changed.
- **More than once an hour?** No path found: the hour is decided under the thread's lock. A closing message that falls due within the hour of a notice goes alone, without the safety sentence.
- **A number of the wrong country?** No. The database accepts only two capital letters as a country, and only the default entity counts.
- **An opted-out person or a member's conversation?** No. It is checked in the change and again at send.
- **The changed assertions of older tests:** allowed, apart from the two `handled: 1` to `handled: 0`, which the orchestrator decided.

## The orchestrator's decisions

- `opted_out` also when the AI works, and `handled: 0` with the closing message: right, kept.
- `inbox.unanswered` for `inbox.handoff`: same recipients and same defaults (in the app, email at once, push). Two effects to know, not changed:
  - a member who had turned `inbox.handoff` off gets the new kind until they turn it off too;
  - a second failed call within the hour hands the conversation over without a new notice, because of the brief's once an hour.

## Open

- Past the limit each website chat now sends its own instant email to every recipient, where there was one a day for the tenant. The brief asks for this; someone who opens many chats can cause many emails.

## Runs

- Full verify, four runs: exit 0 (1730 s), exit 0 (1708 s), exit 1 (1543 s), exit 0 (1622 s, the final tree). The red one was only `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has…", outside the track; it passed alone twice and is known as TADF-04b-1 in `autobuild/FINDINGS.md`.
- The plan's list of existing tests, `check:no-crm-code`, the `generateText` grep, `kpi:ai --gate`, typecheck, lint and check: passed. After `check` and `kpi:ai` only the test file changed; the final verify contains `check`.

No frozen contract file changed. No copied file, new dependency, setting, table, feature key or screen.
