# TADT2S17 · The live check

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1511, Q41.1583, Q41.1576. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1511 Q41.1583 Q41.1576`.

## Outcome

Staff can check once, with an account of our own and without spending, whether TikTok behaves as we read its pages, and hand in the answer as a
commit.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.9 7` (the contract file: short names, gate, rules, what the plan settled)
- `tools/ads/live/run.mjs` and its tests, `tools/ads/manager-sign-in.mjs` (as merged); `docs/HOWTO.md`, "Run a live check and commit its result"
- `packages/server/src/advertising/platforms/tiktok/{steps,raising}.ts`, `packages/server/src/advertising/platforms/tiktok/live.json`;
  `packages/server/test/advertising/platforms/tiktok/speaker.ts`; the lines TADT-5 of `docs/HUMAN_TODO.md`

## Owns

- `tools/ads/live-tiktok.mjs`, `tools/ads/live-tiktok.ts` (its points)
- `tools/test/ads-live-tiktok.test.ts`

## Do not change

- The frame `tools/ads/live/run.mjs` and its closed list of refusals; `live.json` itself (no step writes a finding into it)
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- **No step runs it against TikTok.** Tests run the whole tool against the speaker.
- Arguments of the frame, and `--page` (the identity's text), `--video-url`, `--cover-url` (https), `--form` (optional), `--only <point>`,
  `--results`. Without `--send` it prints the requests it would send, credentials replaced, and sends nothing.
- It uses the binding's own `nextStep`, wire and hosts, makes a paused campaign with one ad group and one ad, reads all back, changes what lowers,
  asks for the points, and removes what it made, also after an error; what could not be removed is printed.
- The money points: `budget_known` (`getObject` **and** `listObjects` give the amount sent, so the strategy is stated as `UNSET` in both),
  `budget_set` (a **lowered** budget reads back to the minor unit; the only `setBudget` the tool may send), `made_paused`, `end_day_kept`
  (`SCHEDULE_START_END`, the day in the account's zone), `stop_kept`.
- The others: `approval`, `button_portfolio`, `button_list`, `custom_identity`, `ad_echo`, `list_lag` (looks for 20 minutes), `repeat_id`,
  `video_name`, `country_served` (contract 5.29: only prints the rows by country beside the places of the campaigns; a person decides, so the
  command never sets it to `confirmed` by itself), `figures_account`, `lead_hook` (stays `open`), and the frame's `result_repeat`. `figures_account` needs an account that has spent,
  with `--yes-this-account <id>`; it only reads.
- `button_list` and `custom_identity` are the only places that build `createAd`: the tool may, the binding may not. A `confirmed` there changes
  nothing by itself.
- **It cannot spend.** The closed list of the frame refuses, before the build and over the finished request: `setStatus` active on a campaign, any
  transfer, a budget or end day above what the tool made, a cap. TikTok adds: no `setStatus` active on anything, no request outside the operations of
  `raising.ts`, nothing below `/bc/` but the reads of the frame.
- Nothing it writes into `live.json` or prints holds an id, a name or a token.

## Done when

- `ads-live-tiktok.test.ts`: `--send` missing: 0 requests; every point confirmed; each point that differs is printed with operation and member;
  `everPassed` becomes true only when all five money points are confirmed and never false again; a kill half-way, and the next run finds and removes
  what is left; an attempt of each forbidden request, by a planted point: refused
- a speaker that raises the budget, starts the campaign or moves the end day by itself: the money point says `differs`
- the printed text and the written file are searched for the test's ids, names and token: none
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests tools/test/ads-live-tiktok.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S17` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S17` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`

## Out of scope

- `--transfer` (18). Running it (staff, TADT2-1).

## Review

By an agent that did not see the work, on Opus at high effort. Try to make it spend: by an argument, by an answer of TikTok, by a kill, by a second
run at the same time. A reviewer does not run the full `pnpm verify` (contract section 1).
