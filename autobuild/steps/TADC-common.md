# TADC: what every step shares

Written by the planning agent on 23 December 2026, on `main` of `3d3529be0`. When texts disagree: the merged code wins; then section
4 of this file; then `autobuild/SPEC.md`; then `docs/design/part-41.md`. Read only the parts your brief names: `node
autobuild/steps/tadc-checks.mjs part 1 2 3 4.7 5.rules` prints sections 1 to 3, default 7 of section 4 and the block `rules` of
section 5. Requirements: `node autobuild/steps/tadc-checks.mjs req Q41.1710 …`, not the whole spec.

## 1. The gate, and what you run

- `pg_ctlcluster 16 main start` first. The gate runs the step's own checks, `node tools/verify.mjs --only typecheck`, `--only lint`,
  `--only check`, and asks for the proof of **one full `pnpm verify` with exit 0**, free step or not.
- In the main checkout you make it yourself, **once, last**, when every other "Done when" item holds:
  `mkdir -p .tmp; nohup node autobuild/steps/tadc-checks.mjs save <step id> > .tmp/save.log 2>&1 &`. It takes 17 to 32 minutes: wait
  in calls of under ten minutes and do not end your turn while it runs. It writes `autobuild/reports/<step id>.verify.json` (never
  edit it) and prints `Verify: exit 0 in <s> s (…)`: copy that line into your report. A later change of code makes it void.
- **Below `/home/user/wt/`** (see `git rev-parse --show-toplevel`) another step is built beside yours: do not run `save`, a KPI or a
  full verify, leave your work uncommitted and write no line `Verify:`. The track session does it (section 6).
- A full run has the container to itself. First `pgrep -af "[v]itest|[v]erify.mjs"`; wait until what runs has ended.
- A failing test of this track is mended at its cause. One this track does not touch: run that file alone; when it passes alone, add
  a line at the end of `autobuild/FINDINGS.md` (id `TADC-F<n>`: file, test, how many runs, that it passes alone), say it in the
  report, run `save` again. **A step never closes on a red run.** Never raise a limit, loosen, skip or remove a test, or add a retry.
- The report has, each at the start of a line with text behind it or below it: `Rule 14:` (what existing code was used or looked
  for), `Provides:` (exported names with signatures), `Deviations:` (or "none"), and `Also changed:` for every file that "Owns" does
  not name, with the reason.
- **A reviewer does not run the full `pnpm verify`** (this wins over rule 4 for reviewers): the step's own checks and the three
  `--only` phases. When it changed code, its report has the line `Changed after the full run:` with every changed file by its path;
  the next step's full run covers them.

## 2. A free step

It uses only what `main` had on 23 December 2026 (`3d3529be0`). It imports, queries, copies or stubs nothing of TADK, TADH, TADS,
TADI, TADG, TADB: no `@erp/ads`, nothing below `packages/server/src/advertising/` outside `results/`, no table `ads_*` but our own
`ads_result*`, not `record_origins`, no feature key `advertising.*`, no function of theirs. What it needs from them is an
**argument** with a type of our own (section 5). The gate runs `free`. It leaves `main` green on its own: tables without a user, pure
functions, tests. Unmerged branches (`origin/claude/final-build-…`) may be read with `git show` for names; nothing is copied.

## 3. Rules of the track

- **Never**: a call to an advertising platform, a real credential, spending, a deploy, a hosted migration, a screen, a browser test,
  a feature switched on, a missing variable that stops the app from starting. Vendors' documentation may be read.
- **Folders.** `results/` is `packages/server/src/advertising/results/`; tests are below `packages/server/test/advertising/results/`;
  `T` is `pnpm test packages/server/test/advertising/results`.
- **Never edited**: `packages/ads*`, `advertising/{transport,changes,leads,planner,policies}/`, `packages/server/src/origins/`,
  `packages/records/**`, `templates/crm/objects/**`, `tools/checks/no-crm-code.mjs`, `docs/design/`, `docs/plan/`, an applied migration
  of another track. In `autobuild/` you write your report and `FINDINGS.md` only.
- **Words.** The words deal, contact, company, companies may not stand in `src/` code or strings (`tools/checks/no-crm-code.mjs`): say
  sale, person, firm. The full names are in the spec's "Words".
- **Time.** Every function that decides takes `now` (ISO text in UTC). No file of `results/` calls `Date.now()` or `new Date()`
  without an argument; after the merge the clock is `adsNow()` of `advertising/core/clock.ts`.
- **Data.** Tenant rows through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes
  and counts only), records through the record store as the bound role, ids from `newId()`. An id from outside is looked up in this
  tenant's rows; another tenant's reads as not found. No transaction is open while a request is out, and no record is read while a
  row is locked. A run has 20 s, a slice 4 s; a request is begun only with 17 s left, else `{ again: { afterSeconds: 0 } }`.
- **Leaks.** No e-mail, phone, name, record title, amount, hash or platform message in a log line, event, audit row, alarm, job
  payload, error or staff answer. Hashing for our tables is `node:crypto` (`createHash('sha256')`).
- **Tests.** Tenants by `createTestTenant`, `purgeTenant`, `withConn`, `grantTenantFeature` of `@erp/db/testing`; a tenant on the CRM
  template by what `packages/server/test/schedule/support.ts` exports. A file cleans what it made, counts only its own rows, and no
  test takes 5 s. One that counts across tenants or moves days works in a database made with `createFromScratchTemplate`.
- **Attack cases** are frozen (`attacks/*.json`, step TADCS02a). A test runs a case as `resultAttack('<id>')`, that literal form. Find
  yours: `grep -n '"step": "<step id>"' packages/server/test/advertising/results/attacks/*.json`. One your step cannot run yet: a line
  `Moved case: <id> to <later step>: <why>` in the report. One that is wrong: `STATUS: BLOCKED` with the reason.
- **Existing code first** (builder rules 14 and 15): the brief names what `main` has; nothing here is a port. The report says it.
- A choice of yours: one line `- <step id>: …` at the end of `docs/DECISIONS.md` under `## Final build, track TADC` (add the heading
  once). In a worktree: in the report under `Lines for docs/DECISIONS.md:`. Size: about 770 lines without tests; much more with a
  clean cut: report the cut, never drop a rule.

## 4. Defaults of the plan

The last corrections of the spec were read by nobody but their writer. Where they contradict each other, the code, or leave a hole,
this is what is built: each time the strictest reading. The step named in brackets writes its DECISIONS line.

1. **An erased person does not free the sale** (1709, 1719, 1720). Q41.1719 empties `record_id` also when only the person record or a
   lead was deleted. Then the unique key no longer holds and the next scan would make a second result of a sale that still exists.
   So `record_id` becomes null **only when the sale itself is deleted**; for a deleted person or lead it stays, everything else of the
   list is emptied, `erased_at` is set. [13a]
2. **A sale that comes back** (1719: "a deleted record is not brought back"; a restore of a tenant can). No result is made for a sale
   whose feed row says `restored`, whose `history` holds a `delete`, or when an erased row of the same kind has the very same
   `won_at`. Counted as `restored`. [09b, 09d]
3. **What the erased row ends as** (1713, 1716, 1719, 1729). `first_sent_at` decides whether the platform stands in the list of places
   that got something. The end state goes by `maybe_taken`: set: `unsure`, `erased`; null: `skipped`, `erased`; `sent` stays `sent`.
   Else a certain refusal would be shown as a doubt, which KAD5 forbids. [13a]
4. **Several people say no with one address** (1701, 1707, 1710). The key of `ads_result_denied` is `(tenant_id, key_hash,
   origin_id)`, not `(tenant_id, key_hash)`: with one row the second "no" would be lost when the first is taken back. [03]
5. **The feed cursor that stands still** (1705, 1706). While the people table is filled, or nothing is bound, the cursor stays; "no run
   for 13 days" would not see that the feed (14 days) has run out. `checked_at` is therefore the instant up to which the feed was
   read, and a gap is `now - checked_at` over 13 days. [03, 09b]
6. **Columns the rules need** (1701): in `ads_result_settings` `pass_cursor jsonb` (the full pass takes many runs), `scan_wait_s int`
   (the doubling wait), `daily_at timestamptz` (what runs once a day); in `ads_results` `looks smallint` (waits of 1, 6, 24 hours).
   Each is empty or 0 at first. [03]
7. **Which results a won sale gets** (1705, 1706, 1709). Never qualified by its `history`: both, the `qualified` one second before,
   with the origin of `won`; this made-up instant is not held against `started_at`. Qualified after `started_at` by a person: both,
   with the real instant. Qualified before `started_at`, or by a file import, or no rule: only `won`. **Once a `won` row exists, no
   `qualified` row is made** (a look that finds its origin later ends, counted `after_won`), **and none is sent after its `won` has
   `first_sent_at`** (`skipped`, `after_won`): the order and "same platform and account" could not hold. [09b, 09d, 11, 12a]
8. **`won` follows its `qualified`** (1709, 1714, 1715, 1716). Bound are platform and account (the same `external_id`, 1714.1 included).
   The target is bound only where one takes both kinds (Meta, TikTok) and the `qualified` was sent to it or may have been: gone:
   `skipped`, `target_gone`. Elsewhere the current target of the kind `won` in that account. The followed row erased: `won` is written
   `skipped`, `erased`. [11, 12a]
9. **`waiting` can be claimed** (1713: the claim names only `ready` and `doubt`). A `waiting` row whose `ready_at` is reached is looked
   at and claimed like a `ready` one. [12a]
10. **Attempts** (1713 against 1716). The claim adds one; an outcome that does not count takes it back in its own record. A killed run
    counts. [12a, 05a]
11. **The causes of `unsure`** (1729 against 1713, 1717). Allowed are also: consent taken back, the age limit, and a second send that
    would hold less, for a row in question; each counted by the run beforehand. `skipped` for `account_gone`, `account_moved`,
    `target_gone`, `after_won` is right when the oracle says the result may not leave. [16a]
12. **Which country a phone has** (1710). Protected is also a number whose calling code belongs to a protected country, even when the
    library names another territory (`+44` Jersey) or finds the number invalid; `00` counts as `+`. [04a]
13. **A match that cannot be finished** (1706, 1713). Past 3 rounds or 50 leads the row is `skipped`, `ambiguous` in the claim too: a
    "no" may stand behind it. In question: `unsure`. [09a, 12a]
14. **The consent job runs without the feature** (1707 names `advertising.results`). With results switched off for a month, a "no" given
    then would be lost when its lead is deleted. Feature `core`; without a row in `ads_result_settings` it does nothing. [09c]
15. **An account connected again** (1714, 1715, 1717). It is a new row of ours with the same `external_id`: it takes over the targets of
    the closed row, before any is looked for or made; the names differ by our account id, so a second target would count a result
    again. [10b]
16. **The share for bidding** (1715). Both numbers go by `won_at` in the 30 days before the end of a day, `sent` by `sent_at` up to it. So
    each of the last 14 days is computed from the rows, and nothing has to be kept. [10a, 11]
17. **`no_match_key`** (1716) is called `no_identifier` by the wires of Meta and LinkedIn: both mean `skipped`, `no_id`. [05a]
18. **Microsoft 5615 without a named entry** comes with `outcome: 'unknown'`: 2 hours as `doubt` when the row had a `msclkid`, else
    `unsure`. [05a]
19. **`advertising.results`** is added to `features.ts` in TADCS07, not in TADCS03: nothing free uses it, and its text names
    `advertising.core`, which comes with TADH. [07]
20. **A send must end somewhere** (1716): `not_processed` and `batch_rejected` do not count an attempt only while another entry of the
    batch was refused by name; without one they are an error of the request. [05a]
21. **The name of a target for both kinds** (1715 names only the two others): `Leads and customers <marker>`. [10a]
22. **When a foreign target matters** (1715, "one in the list or several"). Only when the platform refuses to make ours (`conflict`, a name
    that is taken): with an empty list the next number, else `choose`. A connected Google account with conversion actions of its own
    gets ours beside them; read otherwise, staff would have to act for nearly every connected account. [10a, 10b]
23. **What `won` waits for** (1709, 1710). `skipped` for consent is an end, but the daily question can make the `qualified` row `ready`
    again; then `won` waits again. Both are asked in the same transaction of the daily slice. [11]
24. **The people cursor goes by id** (1707: "by `created_at` and id"). TADI's table has no index on `created_at`; ids of `newId()` begin with
    their millisecond, so the primary key gives the same order. The overlap of one hour is an id made from the time an hour back. [09c]
25. **LinkedIn: one rule per kind and account, and a tie per campaign** (the chain session, 23 December 2026; Q41.1597 of TADL2's spec). This
    replaces Q41.1715's "a new rule for a newer ad group" and "the oldest rule newer than the ad group". The one ready rule of the
    kind serves all; LinkedIn's campaign is **our ad group**, and each pair (rule, ad group) is tied by the binding's extra
    `tieConversion { adGroupId, conversionId }` **before the first result of that pair is sent**, also when LinkedIn or the binding may have
    tied it already: a tie may be repeated. An origin without an ad group has no pair and is sent. A new rule is made only when
    the old one is gone; at most one a day and 20 per account and kind, then alarm `results_target`: a second net. [03, 10a, 10b, 12a]
26. **What a tie leaves behind** (25). Table `ads_result_ties`, one row per rule and ad group: `tying`, `tied`, `refused`. A lost answer, any
    `unknown` or a kill leaves it `tying`: the same tie is sent again after 5 minutes, 1, 6, then every 24 hours; nothing is in doubt,
    because no result went out. A certain refusal (`invalid`, `notFound`, `permission`, `conflict`): `refused`, asked again every 24 hours,
    alarm `results_target`. Only `tied` lets a result go; till then it is `waiting`, `target`, and ends `too_old`. (TADL2 counts such a
    refusal as done for the advertisement; for a result it is not: LinkedIn would take it and not count it.) No `tieConversion` in the
    binding (TADL2 not merged): LinkedIn's results wait, the other platforms go on. [10a, 10b, 12a]

## 5. What steps give each other

Types stand in the file of the step that owns it. A step that needs another shape changes it there and says so in its report.

```ts
// wire-shape.ts (TADCS02b; TADCS07 replaces it by advertising/wire.ts)
// AdsPlatform, WireErrorClass, WireError, WireResult, SendResultsInput, SendResultsOutput: word for word from
// autobuild/specs/part-41/wire.ts.txt
export type ResultPlatform = Exclude<AdsPlatform, 'amazon'>;
export type ResultKind = 'qualified' | 'won';

// countries.ts, consent.ts (TADCS04a)
export const PROTECTED_COUNTRIES: readonly string[]; // 39
export function isProtectedCountry(code: string): boolean;
export function isProtectedPhone(text: string): boolean;
export interface LeaveInput {
  platform: ResultPlatform;
  /** Of the origin the result belongs to. */
  consent: 'granted' | 'denied' | 'unknown';
  /** The origin that says no: of any lead that counts for a "no", or of a kept no. */
  deniedBy: string | null;
  originCountry: string | null;
  /** Every phone number of the person as it is stored. */
  phones: readonly string[];
  firmCountries: readonly string[];
  /** Countries the campaign ran in; null: no campaign, or its places are not known. */
  campaignCountries: readonly string[] | null;
}
export type Leave =
  | { leaves: true; hashes: boolean; consent: 'granted' | 'unknown'; rule: 'granted' | 'not_protected' }
  | { leaves: false; reason: 'denied' | 'consent_missing'; deniedBy: string | null };
export function mayLeave(input: LeaveInput): Leave;

// value.ts, payload.ts, rules.ts (TADCS04b)
export interface MoneyValue { valueMinor: number; currency: string }
export function resultValue(input: { kind: ResultKind; amount: MoneyValue | null; accountCurrency: string; rate: Rate | null }): MoneyValue | null;
export interface SentWith { clickId: string | null; leadId: boolean; hashes: boolean; consent: 'granted' | 'unknown'; rule: string }
export function resultPayload(input: {
  platform: ResultPlatform; eventKey: string; kind: ResultKind; at: string; value: MoneyValue | null;
  clickIds: Readonly<Record<string, string>>; platformLeadId: string | null; landedAt: string | null; originAt: string;
  email: string | null; phone: string | null; leave: Extract<Leave, { leaves: true }>;
}): { ok: true; result: WireResult; sentWith: SentWith } | { ok: false; reason: 'no_id' };
export const RESULT_RULES: Readonly<Record<ResultPlatform, ResultRule>>;
export function tooOld(platform: ResultPlatform, input: { at: string; originAt: string; now: string }): boolean;
export function mayRepeat(platform: ResultPlatform, input: { maybeTakenAt: string; now: string; sentWith: SentWith; sameTarget: boolean; sameAccount: boolean }): boolean;
export function readyAt(platform: ResultPlatform, input: { at: string; originAt: string; waitMinutesAfterClick: number | null; targetMadeAt: string | null }): string;
export type WaitReason = 'billing' | 'account' | 'target' | 'order';
export function nextLook(reason: WaitReason, looks: number, now: string): string;
export function doubtUntil(attempt: number, now: string): string;

// answers.ts (TADCS05a)
export type SendOutcome =
  | { kind: 'ok'; value: SendResultsOutput } | { kind: 'error'; error: WireError }
  | { kind: 'not_sent'; reason: string; retryAfterMs: number | null } | { kind: 'lost'; code: string } | { kind: 'build_threw' };
export interface SentRow { key: string; attempt: number; maybeTakenBefore: string | null; repeatAllowed: boolean; batchSize: number | null }
export interface RowAnswer {
  key: string; state: 'sent' | 'ready' | 'doubt' | 'unsure' | 'refused' | 'skipped' | 'waiting';
  reason: string | null; readyAt: string | null; counted: boolean; takenCleared: boolean; batchSize: number | null;
  error: { class: string; code: string; field: string | null } | null;
}
export interface BatchAnswer { rows: RowAnswer[]; askTarget: boolean; noteRateMs: number | null; alarms: string[] }
export function readAnswer(input: { platform: ResultPlatform; rows: readonly SentRow[]; outcome: SendOutcome; now: string; targetThere?: boolean }): BatchAnswer;

// binding.ts, role.ts (TADCS06)
export type PersonWay = 'self' | 'lead' | 'person' | 'own';
export interface LeadShape { typeId: string; emailFieldId: string | null; phoneFieldId: string | null }
export interface ResultBinding {
  typeId: string; fieldId: string; wonOptionId: string; qualified: { fieldId: string; optionIds: string[] } | null;
  valueFieldId: string | null; way: PersonWay; referenceFieldId: string | null;
  personTypeId: string | null; emailFieldId: string | null; phoneFieldId: string | null;
}
export function findSale(schema: SchemaView, lead: LeadShape): { ok: true; binding: ResultBinding } | { ok: false; issue: string };
export function bindingFits(schema: SchemaView, lead: LeadShape, binding: ResultBinding): boolean;
export function roleFits(config: EffectiveConfig, roleId: string, binding: ResultBinding, lead: LeadShape): { ok: true } | { ok: false; code: 'role_gone' | 'role_too_wide' | 'role_cannot_read' };
export function roleFor(config: EffectiveConfig, binding: ResultBinding, lead: LeadShape): string | null;
/** Four methods and no other; `list` only where the caller asks for it. */
export type ResultReader = Pick<RecordStore, 'get' | 'getMany' | 'history'>;
export function resultReader(store: RecordStore, binding: ResultBinding, lead: LeadShape): ResultReader;
export function resultLister(store: RecordStore, binding: ResultBinding): Pick<RecordStore, 'list'>;

// people-table.ts, match.ts (TADCS09a)
export interface PersonKey { kind: 'email' | 'phone'; value: string }
export function keyHash(tenantId: string, key: PersonKey): string;
export interface OriginFacts {
  id: string; typeId: string; recordId: string; source: string; at: string; landedAt: string | null;
  platform: string | null; accountId: string | null; campaignId: string | null; adGroupId: string | null; adId: string | null;
  platformLeadId: string | null; clickIds: Readonly<Record<string, string>>; country: string | null; consent: 'granted' | 'denied' | 'unknown';
}
/** Filled by TADI's `originsForResults` after the merge (TADCS09c); by tests before. */
export type OriginsOf = (typeId: string, recordId: string) => Promise<readonly OriginFacts[]>;

// moment.ts, cursor.ts (TADCS09b); targets-rules.ts, bidding-rules.ts (TADCS10a): see their briefs
```

## 6. For the track session (this wins over `autobuild/ORCHESTRATOR.md`)

- **Models.** The plan names `fable` so that the three reviews can be written as the spec wants them. The script would therefore also
  give the third and fourth attempt of a **build**, and a third try of a review, to Fable: start those on `opus`, effort `high`, whatever is
  printed (Fable builds nothing). The three Fable reviews are TADCS06, TADCS12b and TADCS14b, `high`. While the account's Fable usage
  of the week is 70 % or more, or Fable is refused: `opus` at `high`, and the reviewer adds the line `| TADC | <step> | <what> | <commits> |`
  to `autobuild/FABLE_OWED.md`. The gate of these steps runs `tadc-checks.mjs reviewer <step>` for it.
- **The pause.** After TADCS00: `node autobuild/ab.mjs pause "waits for TADG, TADB, TADI"`. TADCS05b waits for TADG and TADB in `main`,
  everything after it for TADI. When TADI comes first, move TADCS05b behind the step that is next and `replan`. Merge `origin/main`
  before you resume.
- **Steps side by side** (free half): TADCS02a with 02b; then **TADCS03 alone** (the only migration); then 04a, 04b, 05a, 06, 09b, 10a in
  any pairs; 09a after 03 and 06; TADCS00 alone. At most two agents at a time.
  1. `git worktree add --detach /home/user/wt/<step id> HEAD`, `pnpm install --frozen-lockfile` there; one builder in each, with the prompt
     `ab.mjs` prints and that root. It leaves its work uncommitted and makes no full run.
  2. Both done: a third worktree `/home/user/wt/joined`; apply both diffs (`git -C <wt> add -AN .`, `git -C <wt> diff --binary HEAD -- .
     ':!autobuild'`), copy both reports into its `autobuild/reports/`.
  3. There, with nothing beside it: `node autobuild/steps/tadc-checks.mjs save <first id> <second id>`: one full `pnpm verify`; it writes a record
     for each step, bound to that step's own files, and the line `Verify:` into both reports. Red: back to that step's builder.
  4. In the main checkout, in the order of the plan: `next` prints the step's build (it deletes an old report first); apply that step's
     diff, copy its report and its `.verify.json`, add its lines to `docs/DECISIONS.md`, `gate`, review, `gate`.
- **A step of kind `integrate`** stops the script: put the sentences of its `Plan changes needed:` into the later briefs, `replan`.
- **`tieConversion`** has to be a name of TADS's `callWire` before TADCS10b is built (asked of TADS by TADL2's spec; not in its plan on 23
  December 2026). TADCS01 says whether it is; the gate of TADCS10b runs `needs tie-call`. Missing: tell the chain session at once and build
  TADCS09c and 09d meanwhile. TADL2 itself need not be in `main`: the simulated binding has the extra.
- **At closing.** `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing; the message
  "ready" has `Deploy: migrations 4160 and 4161 run; no variable is needed; nothing runs until advertising.results is on`.
