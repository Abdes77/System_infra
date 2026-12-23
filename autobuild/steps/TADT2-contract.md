# TADT2: what every step shares

Written by the planning agent on 23 December 2026. When texts disagree: the merged code wins for names, never for a rule of
isolation or money; then section 5 of this file; then `autobuild/SPEC.md`; then `docs/design/part-41.md`. Read only the parts your
brief names: `node autobuild/steps/tadt2-checks.mjs part 1 4 5.7 6` prints sections 1, 4, 6 and point 7 of section 5.
Requirements: `node autobuild/steps/tadt2-checks.mjs req Q41.1574 …`; not the whole spec.

Short names: `ADS` is `packages/server/src/advertising/`; `OWN` is `ADS/platforms/tiktok/`; `TST` is
`packages/server/test/advertising/platforms/tiktok/`; `WT` is `packages/ads-wire-tiktok/`; `T` is
`pnpm test packages/server/test/advertising/platforms/tiktok`; `C` is `node autobuild/steps/tadt2-checks.mjs`; `B` is
`node tools/kpi/ads-bindings.mjs --platform tiktok`; "BC" is TikTok's Business Center. "As merged" behind a name: the name is from a
spec or a plan of another track; use the one `docs/DECISIONS.md`, "TADT2: names that differ from the specs", gives for it.

## 1. The gate, and what you run

A full `pnpm verify` takes 1,000 to 1,900 s here, longer than a gate may. So the gate of every step runs the step's own checks, then
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of **one full run that the builder
made** (`autobuild/CHAIN_C.md` difference 8, `autobuild/CHAIN_E.md` difference 12):

- `pg_ctlcluster 16 main start` first. **Once, last**, when every other "Done when" item holds:
  `mkdir -p .tmp; nohup node autobuild/steps/tadt2-checks.mjs save <step id> > .tmp/save.log 2>&1 &`. Wait for it in calls of under
  ten minutes; never end your turn while it runs. It writes `autobuild/reports/<step id>.verify.json` (never edit it) and prints
  `Verify: exit 0 in <s> s (…)`: copy that to the start of a line of your report. A later change of code makes it void.
- A run with a failing test is not `exit 0`. A failing test of this track is mended at its cause. A test this track does not touch:
  run that file alone; when it passes alone, add a line at the end of `autobuild/FINDINGS.md` (id `TADT2-F<n>`, file, test, how many
  runs, that it passes alone), say it in the report, and run `save` again. **A step never closes on a red run.**
- **A full run has the container to itself**: no second test run, builder, reviewer, server or browser beside it.
- Never raise a limit, loosen, skip or remove a test, or add a retry or a timeout. A test ends in under 5 s.
- The long proofs run through `C proof <name>`, which records a run with a hash of all code; on exactly the same code the gate takes
  the record. Names: KAD2, KAD3, KAD17, KAD22, KAD26 to KAD31, KAD43, and `KAD22-planted`, `KAD26-planted`, `KAD28-planted`.
- The repository's typecheck reads `src` only. `C types` runs the type checker over `TST` and our tool: test code here is typed too.

**A reviewer does not run the full `pnpm verify`**: it runs the step's own checks and the three `--only` phases. When it changed
code, its report has one line `Changed after the full run:` that names every changed file by full path.

**For the orchestrator** (this wins over `autobuild/ORCHESTRATOR.md` where they differ):

- **Models.** `models` in the plan ends with opus, so "the strongest model" of a retry is Opus: Fable is never started by a retry. The
  plan writes the two review steps TADT2S20 and TADT2S21 as opus, high. **Start exactly these two builds on Fable at high**, whatever
  the action prints, while the account's Fable usage of the week is under 70 %. Otherwise start them on Opus at high and write the
  line `| TADT2 | <step id> | <what> | git log --oneline --grep '^<step id>' |` at the end of `autobuild/FABLE_OWED.md`. The gate
  (`C fable <step id>`) reads the report's line `Ran on:` or that line. Never `max`, never `xhigh`. No other step runs on Fable.
- **The full run of a review step is yours**: when its agent has ended, run `C save <step id> --report`, then the gate.
- **The pauses.** After TADT2S04: `node autobuild/ab.mjs pause "waits for TADM and TADR"`. Go on when `origin/main` holds what the next
  step's `needs` asks (try `C needs …`) and is merged in here. TADT2S02 needs TADM alone; TADT2S05 needs TADR too.

## 2. Free steps and waiting steps

- The title and the line `Mark:` say it. **A free step** (01, 03, 04) uses only what `main` had on 23 December 2026 (`3d3529be`), and
  touches no file another track edits: everything it makes in code lies in `TST`. It imports `node:`, `vitest`, files of `TST` and, by
  relative path, `WT/src/index.ts` and `WT/src/wire.ts` (tests may: the import rules do not read test folders, and precedents import
  `tools/` and `apps/` the same way). **It changes no `package.json`, no lock file, no `.dependency-cruiser.cjs`**: TADS edits those
  three, so the two dependency lines of A1 come with TADT2S05. It names no feature key, table or function of another track, and never
  copies, stubs or guesses one; types that are not in `main` are quoted in section 6. The gate runs `free`.
- **A waiting step** names in its title what must be in `origin/main`; the gate runs `needs`. Read the lines "TADT2: names that differ
  from the specs" first. A missing *name* with a small substitute (an export) is added where it belongs and named under
  `Also changed:`. A missing *behaviour* of the claim, the guard, the door or Q41.1519: `STATUS: BLOCKED` with the exact need. Nothing
  of the claim, the guard or the door is written a second time.

## 3. Two steps at once

These may be built side by side, because neither needs the other and they own different files: **01 and 03**; 04 beside 01; 11 beside 08
or 09; 13 beside 12. Steps that edit files of TADS (07, 10, 11) never run at the same time. At most two agents at a time.

1. The first step is built in the main checkout as always. For the second the orchestrator makes a git worktree outside the checkout at
   the current commit (`git worktree add --detach <path>`), runs `pnpm install --frozen-lockfile` in it, and starts the builder there
   with the prompt `ab.mjs` uses, the root replaced by the worktree's path, on the model the plan names.
2. That builder leaves its work **uncommitted**, runs its own test files there, and **never `save`, a KPI or a full verify**. It does not
   touch `docs/DECISIONS.md` or `autobuild/FINDINGS.md`: its lines stand in its report under `Lines for docs/DECISIONS.md:`. A step
   that uses the database is never the second one while the first tests: both use `erp_test`.
3. The first step closes as always: `save`, gate, review, commit. Then the tool issues the second; start no agent for it.
4. Its diff (`git -C <path> add -A -N .`, then `git -C <path> diff --binary HEAD -- . ':!autobuild/reports'`) is applied **uncommitted** to
   the main checkout with `git apply`, its report is copied, its lines go to the end of `docs/DECISIONS.md`.
5. With no agent at work, `C save <step id> --report` runs; then gate, review, commit. `git worktree remove --force <path>` at the end.
   A conflict or a red run caused by the join is mended by a builder in the main checkout.

## 4. Rules of the track

- **No call to an advertising platform's API, no real credential, nothing that spends or moves money, no deploy, no hosted migration, no
  screen, no browser test, no new permission, feature key or package.** TikTok's documentation may be read:
  `https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=<number>` gives a page as JSON (tried on 23 December
  2026). A page that cannot be read is named in the report, and the shape stays `confirmed: false`.
- **Size.** Aim at 770 changed lines of code and tests. More is no failure: finish and write `Size: <code> + <tests>`. Only a step that would
  pass 1,500 lines and has a clean cut is reported `STATUS: BLOCKED` with the cut. Table-driven tests keep it small. Never cut a rule.
- **Money** is whole minor units with a currency. What limits spending rounds against us. **An instant** is ISO 8601 text in UTC; a day
  is `YYYY-MM-DD` in the account's zone. Every function that decides takes `ctx.now`; nothing in `OWN` reads a clock.
- **Writes** of tenant rows only through `commitChange`, in the place the core already does it. No request while a transaction is open.
- **No `WireError.message` and no text of TikTok** in a log, alarm, need, audit row or notification: codes and our own ids only.
- **An edit in a file of TADS, TADH, TADI** stands behind the platform's name (`'tiktok'`) unless the brief says otherwise, has a case that
  another platform behaves as before, and keeps every line that is there. Other bindings edit the same files; keep theirs.
- `WT/src/wire.ts` never changes. The requests of the plain `createAd` never change by a byte.
- **Cases** (`TST/{order,attacks,errors}/*.json`, TADT2S01). The gate runs `cases --step <step id>`: every case with your id must be called
  as `tiktokCase('<id>')`, that literal form, in a test. Find yours first: `grep -rn '"step": "<step id>"' <TST>`. A case that your step
  cannot run gets a later step whose checks run `cases --step`, with a line in `docs/DECISIONS.md`. A hole you find: add a case with the
  next free number, before your code. Expected results are never changed to fit code; one that is wrong by the spec is corrected, and the
  report says which and why. The one exception is TADT2S05: step keys that the merged `defaultStep` names differently.
- **Use what exists** (builder rules 14 and 15). The report's line `Rule 14:` names what was used or looked for.
- Test tenants: `createTestTenant`, `purgeTenant`, `withConn`, `grantTenantFeature` of `@erp/db/testing`; whole runs use TADS's
  `test/advertising/sim/world.ts` (`startWorld`, as merged). A file cleans what it made and counts only its own rows.
- `docs/DECISIONS.md`: one line `- <step id>: …` at the end, under `## Final build, track TADT2` (add the heading once). In `autobuild/`
  you write only your report and `FINDINGS.md`.
- **Isolation, decided. No step loosens it, no merged code excuses it:**
  1. `/identity/get/` with our Business Center is refused at the tenant's door in every version: it would list every tenant's TikTok
     accounts. For a managed row the whole path is refused.
  2. A managed account learns of a TikTok account only through TADM: `sendManager`, a yes or no against the **one** id staff entered.
  3. `identity_authorized_bc_id` stands in a managed account only in the **body** of `POST /open_api/v1.3/smart_plus/ad/create/`, equal to
     the row's `parentExternalId`, with the identity vouched for (`objects`).
  4. Every test that runs requests through the door runs **both** `checkAccount` and `staysInAccount`.
  5. A budget that cannot be read is null. An upper bound is given only where TikTok publishes one and the setting can be read. Never
     "the rest of the account's limit".

## 5. Settled by the plan: where the spec, the code and the other plans disagree

1. **A missing strategy** (Q41.1576, 4: "`budget_auto_adjust_strategy` missing: null"). The code (`WT/src/objects.ts`, `budgetOf`) says so for
   the Smart+ path only; TikTok's ordinary path has no such field, and there a daily budget is known. **The code stays.** Read
   literally, the sentence would make every campaign a person made by hand unknown and stop all raises of the tenant everywhere.
2. **The bound of a budget that raises itself** is given only for what TikTok's page 1843312852800706 describes (read again on 23 December
   2026): `AUTO_BUDGET_INCREASE` with mode `BUDGET_MODE_DYNAMIC_DAILY_BUDGET`; `SCALE_BUDGET` with mode `BUDGET_MODE_DAY` and a readable
   `increase_budget`. Still null: another mode; `scheduled_budget` not 0; `current_budget` or `scale_budget_setting` beside `UNSET`, beside no
   strategy or beside the other strategy.
3. **"A bound above the mirror's budget fails the check before a start"** holds only until the next structure read, which writes the bound
   into the mirror. That is safe: the guard then counts the bound. Do not build a comparison with the plan's first budget: it would
   refuse every campaign whose budget was raised rightly.
4. **`setBudget` on a campaign whose budget raises itself** is never confirmed: the wire calls the answer unknown (`FIXED_DAILY`) and the read
   gives the bound. `readBack.expect` asks for the exact amount; the change ends `failed`, never `applied`. For a lowering one the core's
   rule for a lowering change that cannot be done applies (it pauses the campaign). A case holds it.
5. **`<n>` in `upload_video:<n>_t<k>`, `upload_image:<n>_t<k>`, `video_state:<n>`** is a position, and Q41.1519 point 9 forbids positions. It is
   the position in the media list of the action itself, which never changes between two runs; so it stays. No other key has a position.
6. **30 days for a portfolio** (Q41.1573, 3): `nextStep` is pure and `facts.assets` has no date. So the age is judged where the facts are
   read (`core/assets.ts`, TADT2S07): a row of kind `call_to_action` older than 30 days is not given.
7. **The role of `identity_authorized_bc_id`.** At TADH's `783d0a829` it is an `identity`; TADMS07b keeps that and lets it pass in the body when
   `objects` holds the BC's id. `namedAs` gives the bare TikTok id only (Q41.1578, 3), so such an ad would be `other_object`. Q41.1579 is
   right: role `manager`. TADM's row of `sendManager` and its samples must still pass after the change; TADT2S06 runs them.
8. **TADM's extras are five operations and `targetOf`**: `listTransfers`, `transferRoom`, `closeAccount`, `listTrades` and `listLinkedIdentities`
   (TADMS07), the last of which Q41.1576 point 1 leaves out. `raising.ts` lists it as `read`.
9. **Names in `raising.ts`**: an operation of the wire by its name; `manager.<name>`; `tiktokAds.<name>`; `managedExtras.<name>`. `setStatus` has
   one entry per status.
10. **KAD22** goes into `tools/kpi/ads-bindings/kad22.mjs`, a file of its own (TADR Q41.2205: "a KPI registers by a file"), not into
    `ads-bindings.mjs`.
11. **The cases of the order** lie in `TST/order/`, not in `test/fixtures/tiktok/order/` (Q41.1574 names the one, the outline the other).
12. **A campaign without a budget of its own** (`BUDGET_MODE_INFINITE`, the budget stands on its ad groups; only made by hand). The wire gives null
    for the campaign and the amounts on the ad groups. TADT2S05 looks what TADS's guard input does with it. If it takes such a campaign for
    unknown although every ad group's budget is known, TADT2S11 adds the sum of the ad groups not removed; one unknown among them: null.
13. **Pausing by `/smart_plus/…`** works for Smart+ campaigns. A campaign a person made by hand is never started or paused by us (the wire's
    `getObject` answers null for it). TADT2S05 checks that no job of TADS sends `setStatus` for one that is not `ours`.
14. **False unlisted spending.** TikTok's page says that figures of stopped ads may not always come, and `campaign` may lack what a removed
    campaign spent while `account` has it. Then the difference is taken for unlisted spending although it is ours. The safe reading stays
    (the raises wait), and the need says what to do. In a managed account such a difference must not stop the account by itself: spending the mirror
    knows for a campaign of ours that is missing in the answer is taken off first (TADT2S11).
15. **The kinds of `ads_assets`.** The migrator runs files by number, so on a fresh database the last list decides. `C kinds` compares it with
    every other list; it runs in 07 and again after each merge of `main`.
16. **The pause after a create that came out different, `created_twice`, stops read again before raising steps and the mirror from `keep().object`** are
    TADS's for every platform (agreed on 23 December 2026). The pause after a **failed check before a start** is still open: TADT2S10
    plans it, and it falls away if the merged code has it.
17. **Review steps 20 and 21 have a repair step each** (`TADT2S20r`, `TADT2S21r`), so the plan has 25 steps instead of 23. The reason: Fable
    builds nothing, a finding on isolation or money is mended by one agent and read by another, and the tool keeps a step's own review
    for the repair. The form is TADM's.
18. **"A failed check"** is a read that answered and whose `expect` said no; `getObject` that answers null is one. A read that was lost, `rate` or
    `transient` is none: nothing is started, nothing is paused, it is asked again.

## 6. Names and shapes

Quoted from TADR's part (Q41.1503); not in `main` on 23 December 2026. `TST/speaker-types.ts` holds them until TADT2S05.

```ts
import type { AdsPlatform, WireRequest, WireResponse } from '../../../../../ads-wire-tiktok/src/wire.ts';
export type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };
export interface Heard {
  /** A name of `AdsWire.operations`, `manager.<name>`, or an extra of the binding. */
  operation: string;
  accountId: string | null;
  managerId: string | null;
  /** The Page whose token the request carries (Meta), else null. */
  asPage: string | null;
  objectIds: readonly string[];
  /** The input as `wire.ts` types it, read back from the request alone. */
  input: Json;
}
export interface Speaker {
  platform: AdsPlatform;
  /** Throws for a request the platform would refuse as malformed. */
  hear(request: WireRequest, at: { asPage: string | null }): Heard;
  /** The platform's own form of what happened. `value` is the operation's output type. */
  say(heard: Heard, result: { ok: true; value: Json } | { ok: false; code: string }): WireResponse;
}
```

**The order of requests** (Q41.1574; `defaultStep`'s own keys win where they differ, section 4 "Cases"):

| Change | Step key | Operation | `after` | Raises |
| --- | --- | --- | --- | --- |
| `create_campaign` | as `defaultStep` | `findTargets` per missing place or interest; `createCampaign`, `paused` | `repeat`; `marker` | no |
| `create_ad_group` | as `defaultStep` | `findTargets`, `createAdGroup` | `repeat`; `marker` | no |
| `create_ad` | `upload_video:<n>_t<k>` | `uploadVideo` per missing video | `repeat` | no |
| | `upload_image:<n>_t<k>` | `uploadImage` per missing cover | `repeat` | no |
| | `video_state:<n>` | `videoState`, `waitWhen` until `ready` | `repeat` | no |
| | `words` | `tiktokAds.recommendCallToAction`, only without a kept portfolio | `repeat` | no |
| | `portfolio` | `tiktokAds.createCallToAction`, only after `words` | `repeat` | no |
| | `ad` | `tiktokAds.createAdWithCallToAction`, `cost` 2 | `marker` | no |
| `set_status` `active` (campaign) | `check_campaign`, `check_ad_group:<our id>`, `status` | `getObject` …, `setStatus` | `repeat`; `value` | `status`, last |
| `set_status` `paused`, `removed` | `status` | `setStatus`, no read before it | `repeat` | no |
| `set_budget` | `budget` | `setBudget`, kind `campaign`, `confirm` | `value` | up: yes, last |
| `set_end_day` | `end_day:<our id of the ad group>` | `setEndDay`, one ad group each | `value` | later: yes |
| `set_bid` | `bid` | `setBid`, kind `ad_group`, the ad group with the lowest id | `repeat` | no |
| `set_account_cap`, `create_keywords`, `add_negative_keywords`, `create_lead_form` | – | `refuse('not_supported')` | – | – |

## 7. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; then each "Done when" item with command and result; `Verify: exit 0 in …` (section 1; not by
the second of a pair and not by a review step); `Rule 14:`; `Size:`; `Deviations:`; `Also changed:`; `Provides:` (exported names with their
signatures, for the next builders); `Skipped:`. **A label and its answer stand on the same line**; write "none" where there is nothing.
