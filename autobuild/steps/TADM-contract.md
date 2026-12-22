# TADM: what every step shares

Written by the planning agent on 22 December 2026. Every brief lists this file under "Read". When texts disagree: the merged
code wins; then section 6 of this file; then `autobuild/SPEC.md`; then `docs/design/part-41.md`. Print the requirements your brief
names with `node autobuild/steps/tadm-checks.mjs req Q41.1201 …` and read those in full, not the whole spec.

## 1. The gate, and what you run

A full `pnpm verify` takes 1,000 to 1,900 s here, longer than a gate may. So the gate of every step, free or not, runs the step's
own checks, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of **one full run
that the builder made** (`autobuild/CHAIN_C.md` difference 8, `autobuild/CHAIN_E.md` difference 12):

- `pg_ctlcluster 16 main start` first. **Once, last**, when every other "Done when" item holds:
  `mkdir -p .tmp; nohup node autobuild/steps/tadm-checks.mjs save <step id> > .tmp/save.log 2>&1 &`. Wait for it in calls of under
  ten minutes; never end your turn while it runs. It writes `autobuild/reports/<step id>.verify.json` (never edit it) and prints
  `Verify: exit 0 in <s> s (…)`: copy that to the start of a line of your report. A later change of code makes it void.
- A run with a failing test is not `exit 0`. A failing test of this track is mended at its cause. A test this track does not touch:
  run that file alone; when it passes alone, add a line at the end of `autobuild/FINDINGS.md` (id `TADM-F<n>`, file, test, how many
  runs, that it passes alone), say it in the report, and run `save` again. **A step never closes on a red run.**
- **A full run has the container to itself**: no second test run, builder, reviewer, server or browser beside it.
- Never raise a limit, loosen, skip or remove a test, or add a retry or a timeout. A test ends in under 5 s.
- The long proofs (KAD17, KAD22, KAD23, KAD24, KAD25, KAD2) run through `node autobuild/steps/tadm-checks.mjs proof <name>`,
  which records a run with a hash of all code; on exactly the same code the gate takes the record.

**A reviewer does not run the full `pnpm verify`**: it runs the step's own checks and the three `--only` phases. When it changed
code, its report has the line `Changed after the full run:` that names every changed file by full path (one line).

## 2. Free steps and waiting steps

- The title and the line `Mark:` say it. **A free step** uses only what `main` had on 22 December 2026 (`7cdb2546`). It imports no
  `@erp/ads`, no `@erp/ads-wire-*` and nothing below `packages/server/src/advertising/` outside `managed/`; it names no feature key
  `advertising.*`, no table or function of another track; it never copies, stubs or guesses a piece of them. The gate runs `free`.
- **A waiting step** names what must be in `origin/main` first; `main` is then merged into this branch by the track session. The
  gate runs `needs`. Step TADMS01 checks every name and writes the differences to `docs/DECISIONS.md` ("TADM: names that differ from
  the specs"): **read those lines before you use a name of another track.** A missing name with a small substitute (an export, an
  optional member) is added in TADS's folder by the step that needs it and named under `Also changed:`. A missing behaviour of the
  claim, the guard or the transport: `STATUS: BLOCKED` with the exact need.
- **The proof of a Page (Q41.1234) is built in one step, TADMS16b.** Another requirement that points to it: build your part and leave
  the pointer to TADMS16b. The columns stand in 4120 from the start, the attack cases in TADMS02a.

## 3. Two steps at once

The orchestrator may build two steps side by side, never more, each in a git worktree of its own, when the line `Beside:` of both
briefs allows it: no dependency, no common file. The local databases are common to all worktrees:

- A step that adds or changes a migration (TADMS03, TADMS04, TADMS05) changes those databases for everybody. While it is open, the other
  step may write code and run its own test files, but **no full run**.
- A full run needs a checkout whose migrations are those of the local databases (`packages/db/test/tenant-tables.test.ts` and the
  isolation suite read the catalog). So a worktree that is older than a finished migration step first takes that step's commit in,
  or it is red for that reason alone.
- A step that corrects one of our applied migrations in its file rebuilds the databases (section 5). A checkout with the older file
  then fails with `MigrationChangedError` until it has taken the correction in.
- Only one step at a time runs `save` or a KPI, and the other one stands still meanwhile.

## 4. Rules of the track

- **No call to an advertising platform or to Stripe, no real credential, nothing that spends money, no screen, no browser test, no
  new feature key, permission or alarm code, no deploy.** Reading a vendor's documentation is allowed where a brief says so.
- **Folders.** `managed/` is `packages/server/src/advertising/managed/`, tests are below
  `packages/server/test/advertising/managed/`, `T` is `pnpm test packages/server/test/advertising/managed`. No file is made in
  `advertising/accounts/`, which this track shares with TADI; who is merged second keeps both sides of an edit there.
- **Size.** Aim at 770 changed lines of code and tests. A step that would pass it by much and has a clean cut: finish the first
  half whole, report `STATUS: BLOCKED` with the cut. Table-driven tests keep it small. Never cut a rule to fit.
- **Money** is whole minor units: `bigint` in the database, a safe integer in code, with a currency. What limits spending rounds
  against us. **An instant** is an ISO 8601 text in UTC, the form TADS's `adsNow()` answers; a day is `YYYY-MM-DD`, a month
  `YYYY-MM`, in the account's zone. **Every function that decides takes `now`.** No file of `managed/` calls `Date.now()` or
  `new Date()` without an argument, or uses SQL `now()` but in `updated_at = now()`: a test of TADS reads the folder for it.
- **Writes** of tenant rows only through `commitChange`, one audit row for each change of state. It wants at least one event: where
  the spec names none, use the topic your brief names, with ids and codes only. `commitChange`, a claim or a definer function is
  never called while a request is open, and no request goes out while a transaction is open.
- **Never in a task, event, audit detail, log line or job payload:** a name, an address, a phone number, an amount, a token, a
  platform's message, another tenant's id.
- **Ids** from `newId()`. An id from outside is looked up in this tenant's rows before use; another tenant's reads as "not found".
- **Use what exists** (builder rules 14 and 15). The report's line `Rule 14:` names what was used or looked for. This track needs no
  new package but `fast-check`, a development tool (section 6, point 9).
- Built-in text of this track: `managed/locales/en.json`, read by `managedText(key, vars)` of `managed/text.ts` (made in TADMS12a
  after `packages/server/src/inbox/text.ts`).
- Test tenants: `createTestTenant`, `purgeTenant`, `withConn`, `grantTenantFeature` of `@erp/db/testing`; a file cleans what it made
  and counts only its own rows (`docs/HOWTO.md`, "Write a test that runs beside the whole suite"). A file that changes
  `platform.ads_managed_settings`, counts all slots of a platform or runs simulated days works in a database of its own: made once
  per file in `beforeAll` with `createFromScratchTemplate`, dropped in `afterAll`; pattern
  `packages/server-admin/test/staff-roles/scratch.ts`, after the merge TADS's `test/advertising/sim/world.ts`.
- **Attack cases** (`managed/attacks/*.json`, step TADMS02a). The gate runs `attacks --step <step id>`: every case with your id must
  be called as `managedCase('<id>')`, that literal form, in a test. Find yours first:
  `grep -n '"step": "<step id>"' packages/server/test/advertising/managed/attacks/*.json`. A case your step really cannot run gets a
  later step whose checks run `attacks --step`, with a line in `docs/DECISIONS.md`.
- Expected results (`managed/expected/*.json`, `managed/attacks/*.json`) are never changed to fit code. One that is wrong by the
  spec: correct it, and the report says which, and why by the spec's words.
- `docs/DECISIONS.md`: a choice of yours is one line `- <step id>: …` at the end, under `## Final build, track TADM` (add the heading
  once). In `autobuild/` you write only your report and `FINDINGS.md`.
- A frozen file (`packages/*/test/contract/**`, `docs/contracts/**`) is not expected to change. If a list there must grow:
  `docs/HOWTO.md`, "How to change a frozen contract", `pnpm contract:record`, clause and reason in `docs/DECISIONS.md`, and the
  reviewer lists the full path.
- A file outside "Owns" that had to change: one line `Also changed:` in the report with its full path and the reason. Otherwise the
  check `scope` fails.

## 5. Migrations and the shared lists

- Ours: `tenant/4120_ads_managed.sql`, `platform/4121_ads_slots.sql`, `platform/4122_ads_tasks.sql`; `4123` to `4129` stay free. The
  migrator applies every file not yet applied, whatever
  its number: on a fresh database 4120 runs after TADS's 4110 to 4119, on ours before them. So **a file of ours names no table,
  column, function or type of another track.**
- `pnpm db:migrate` and `pnpm db:migrate --target test`. A migration applied once refuses a changed file. Until the track is merged,
  a mistake in one of our files is corrected **in the file itself**; then the local databases are rebuilt: drop every database listed
  in `tools/db/lib.mjs` under `databases`, `pnpm db:setup`, both `db:migrate` commands, then
  `pnpm test tools/seed/platform.test.ts` once.
- Additive only; `docs/HOWTO.md`: "Add a tenant table", "Add a table that names a tenant outside schema tenant", "How to add a
  definer function".
- The shared lists: `packages/db/src/{tenant-tables,platform-api,contract}.ts`, `packages/db/src/schema/{tenant,platform}.ts`,
  `packages/db/test/{tenant-rows.ts,client-role.extras.json}`, `packages/server/test/isolation-inputs/platform-api.ts`,
  `packages/server/test/isolation/{world.ts,client-functions.test.ts,platform-api.test.ts}`,
  `packages/server-admin/src/{procedures/delete.ts,restore/outside.ts}` and
  `packages/server-admin/test/export-delete/export-delete.test.ts`. Other tracks add lines there too: add yours, change nothing else.

## 6. Settled by the plan, where the spec is open or the running tracks differ from it

1. **The platform functions take the time.** The spec's signatures have none, and "no decision reads another clock than `adsNow()`".
   So every function of 4121 and 4122 that stamps or compares a time has a last argument `p_now`, required, null refused; `run_at` of
   the daily look is that argument there. They do not check it against the database's clock: a false time could only disturb growth
   limits and the age of a task, and TADS's check is in 4115, which our files may not name. TADMS10 judges this.
2. **`registerManagedAccount(db, actor, input)` commits by itself** in TADS's plan (TADSS11a), so the record of Q41.1223 step 5 cannot
   be one transaction. The order is: `ads_slot_used`; `registerManagedAccount` with our `accountId` (the same id with the same values
   answers the row that is there); then `made`. A kill between them leaves `sending`, which the read-back finishes.
3. **Routes** (TADSS05c, 11a) have a claim id: `withRoute(db, { platform, kind, externalId, accountId }, commit)` claims, runs the
   commit and releases on failure; `routeClaims` and `releaseRoutes` give them back at a closing. A managed account keeps its route
   `account` for good (`kept_closed`).
4. **TADS's daily `tidyRoutes` releases a route older than an hour that no account row uses.** This track claims a Page weeks before
   its account exists. So TADMS16a adds one port in `advertising/accounts/routes.ts`, through which `tidyRoutes` also counts the
   Pages of our open requests as in use. The spec sees this only for TADI's `matchRoutes`. It is a third place edited in `accounts/`.
5. **A stop at the level of one account** is TADS's `stopIn(tx, { level: 'account', accountId, cause: 'system_<code>', … })`, ended by
   `endSystemStop`, which ends no stop of staff, the tenant or the watchdog. `stopAdvertising` stops the whole tenant and is not it.
   The identity on an account row is set with `setManagedFacts(tx, …)`, its status with `setAccountStatus(tx, …)`.
6. **`advertising.account.changed` has two payloads**: TADS's life of an account sends `{ accountId, status, needs }`, this track
   `{ accountId, platform, state }`. The spec's topic stays (TADA listens to it). Who reads the topic checks which member is there.
7. **`ads_due`**: TADS's plan gives its table all nine kinds, `accounts` and `deposits` among them, so 4122 does not touch it. TADMS01
   checks it; `connects` checks at the end that the last list written still holds both.
8. **`FLEET_RULES`**: a test of TADH wants its rule `ads_wrong_account` last. Ours stand directly after `ISOLATION_DEFECT_RULE`.
9. **`fast-check` 5.0.1** is not in `main` (the spec says it is in the catalog). TADK and TADY add it on their branches; TADMS18a
   writes the same lines (`autobuild/CHAIN_E.md` difference 10).
10. **Columns the rules need and design 7 lacks**, all in 4120: `paused_seconds` on requests and deposits (time in which reading was
    not allowed, added by each look that could not read); on requests `identity_none_at` (the first of two reads that said `none`,
   Q41.1232), `identity_signed_by` (our id of the connection that listed the Page last: it is asked first) and `identity_lease_until`
   (two callers share one list), both for Q41.1234.
11. **The staff side sends nothing.** A staff procedure writes rows and queues a job.
12. `pnpm accept:run --only verify` is stopped at 1,000 s; the builder's `save` run stands for it in TADMS32.

## 7. The rules without a database: names and shapes

Pure files in `managed/`, made by the free steps, used unchanged by the waiting ones. What they must answer is in the spec; only names
and shapes are fixed here. Members may be added, none renamed.

```ts
// rules.ts (TADMS06a)
export const PLATFORM_RULES: { readonly google: PlatformRule; /* meta, microsoft, tiktok, linkedin */ };
export type ManagedPlatform = keyof typeof PLATFORM_RULES;

// deposit-amount.ts (TADMS18a). Amounts are whole minor units of one currency.
export interface DepositFact {
  id: string;
  /** Never 0; below 0 is back. A loss is below 0, its reversal above. */
  deltaMinor: number;
  /** TikTok's own amount, tax included, with the sign of deltaMinor; null until found. */
  movedMinor: number | null;
  cause: 'top_up' | 'lower' | 'idle' | 'stopped' | 'leaving' | 'staff' | 'outside' | 'loss';
  state: 'ready' | 'sending' | 'unknown' | 'done' | 'failed';
  failedHow: 'answer' | 'silence' | 'staff' | null;
  sentAt: string | null;
  transactionId: string | null;
}
/** One TikTok account. seenMinor null: never read, or left out (Q41.1243). */
export interface AccountMoney { rows: readonly DepositFact[]; spentMinor: number; seenMinor: number | null }
export function putIn(a: AccountMoney, how?: { losses: 'stand' | 'added_back' }): number;
/** What lies there by the third count and no row explains; 0 when nothing. */
export function unexplained(a: AccountMoney): number;
export function seenAtReading(input: { spentMinor: number; balanceMinor: number }): number;
export function outAtReading(a: AccountMoney, balanceMinor: number): number;
export interface MonthBase { month: string | null; baseMinor: number | null; outMinor: number | null }
/** The first reading of a month copies the old outMinor to baseMinor. */
export function nextBase(old: MonthBase, reading: { month: string; outMinor: number }): MonthBase;
export function freeMinor(input: {
  receivedMinor: number | null; costs: readonly (number | null)[]; putIns: readonly (number | null)[];
}): number;
export function monthMinor(input: {
  limitMinor: number;
  /** Set when the 7 days reach into the next month. */
  nextLimitMinor: number | null;
  figuresMonthMinor: number; putInMinor: number; balanceMinor: number;
  baseMinor: number | null; spentBeforeMonthMinor: number;
}): number;
/** small: something is wanted, but not the platform's smallest amount. */
export function amountIn(input: {
  needMinor: number | null; balanceMinor: number; monthMinor: number; freeMinor: number; minInMinor: number | null;
}): { deltaMinor: number; small: boolean };
/** For the guard's input. untilEndMinor null: figures unknown. */
export function heldMinor(input: { putInMinor: number; spentMinor: number; untilEndMinor: number | null }): number;

// deposit-loss.ts (TADMS18b)
/** 0 or below. */
export function amountBack(input: {
  ask: { how: 'all' } | { how: 'amount'; minor: number } | { how: 'lower'; monthMinor: number; freeMinor: number };
  balanceMinor: number; maxBackMinor: number | null;
}): number;
/** The most that may be written off in all; balanceMinor 0 when it cannot be read (Q41.1243). */
export function lossRoom(a: AccountMoney, balanceMinor: number): number;
/** What must be reversed now, 0 or above. */
export function lossToReverse(a: AccountMoney, balanceMinor: number): number;
/** Q41.1202: what may still lie there when nobody looks any more; 0 when a later reading of 0 proves that nothing does. */
export function leftMinor(a: AccountMoney, facts: {
  balance: { minor: number; readAt: string } | null; lastDepositEndedAt: string | null; lastPauseAt: string | null;
}): number;

// look-times.ts, account-doubt.ts (TADMS15a)
/** 5, 15, 60 minutes, 6 and 24 hours after sentAt, then daily; pausedSeconds do not count. */
export function nextLookAt(input: { sentAt: string; now: string; pausedSeconds: number }): string;
export interface FoundAccount { accountId: string; name: string; currency: string; hasRoute: boolean }
export type SearchVerdict =
  | { kind: 'ours'; accountId: string; others: string[] }
  | { kind: 'other_currency'; accountId: string }
  | { kind: 'again' } | { kind: 'too_many_attempts' } | { kind: 'wait' } | { kind: 'ask_staff' };
export function judgeSearch(input: {
  hits: readonly FoundAccount[]; marker: string; currency: string; completeReads: number; lastCompleteAt: string | null;
  sentAt: string; now: string; pausedSeconds: number; attempt: number;
}): SearchVerdict;

// deposit-match.ts (TADMS20a)
/** One line of TikTok's list. deltaMinor without tax, outOfCenterMinor with it, both with the sign of the movement. */
export interface TransferEntry { id: string; accountId: string; deltaMinor: number; outOfCenterMinor: number; at: string }
export function matchTransfers(rows: readonly DepositFact[], entries: readonly TransferEntry[]): {
  matched: { depositId: string; entry: TransferEntry }[]; outside: TransferEntry[];
};
export function judgeDoubt(input: {
  deltaMinor: number; sentAt: string; balanceBeforeMinor: number;
  /** Highest (money in) or lowest (money back) reading since sentAt; null: none. */
  balanceSinceMinor: number | null;
  completeReads: number; lastCompleteAt: string | null; now: string; pausedSeconds: number;
}): 'wait' | 'silence' | 'ask_staff';
/** From when the list is read: the daily look, the weekly long one, a closed account. */
export function readListFrom(input: { lastCompleteAt: string | null; lastLongAt: string | null; now: string }): string;
```

## 8. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; then each "Done when" item with command and result; `Verify: exit 0 in …`; `Rule 14:`;
`Deviations:`; `Also changed:`; `Provides:` (exported names with their signatures, for the next builders); `Skipped:`. Write "none"
where a line has nothing.
