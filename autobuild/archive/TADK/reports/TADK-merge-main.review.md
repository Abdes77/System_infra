# Review: merge of `main` (72a6fb265) into TADK, commit acea512de

**Verdict: the merge is right. No line of either side is lost.** One finding that the merge made visible (F1, the
longest address at Meta) was mended afterwards on the coordinator's order, uncommitted; a smaller one of the same kind is
open (F2). Sections 1 and 2 describe the commit acea512de, before that mend.

Ours is fce5e862d, main 72a6fb265, the merge base 4a3dfb7ef.

## 1. The 17 files both sides changed

For each file the changed lines of `git diff <base> fce5e862d` were compared, in order, with those of
`git diff 72a6fb265 acea512de`. Equal means: all our lines are there, once, in our order, and no line of main is removed.

| File | Result |
| --- | --- |
| `.dependency-cruiser.cjs` | equal (3 lines): the folder, the rule `money` and `workflow/canonical`, its comment. Main's new form (one rule per folder) keeps it; proven by fault 2 below |
| the list of owed reviews (`autobuild/*_OWED.md`) | equal (19 lines); see R1 |
| `autobuild/FINDINGS.md` | equal (3 lines), same heading |
| `autobuild/kpi.json` | main's plus `KAD1`. Not taken: our newer K6 reading (45.7 ms); main's 139.4 ms stays, target 150 ms. Both rows are in `docs/KPI_LOG.md` |
| `docs/ARCHITECTURE.md` | equal (121 lines). Section 2 has `ads -> money, workflow (canonical only)` once, beside main's new packages; the section on the kernel stands at the end |
| `docs/BUILD_REPORT.md` | equal (108 lines), one section at the end |
| `docs/DECISIONS.md` | equal (432 lines). "Final build, track TADK" occurs once and is byte for byte our section; every entry in it starts with TADK; no TADK entry stands outside it; the rest of the file is main's |
| `docs/HOWTO.md` | equal (92 lines): the row of the KAD1 command and two sections at the end |
| `docs/HUMAN_TODO.md` | equal (2 lines), same heading |
| `docs/KPI_LOG.md` | equal (8 rows), at the end of the table |
| `docs/acceptance/suites.json` | main's whole. Not taken: seconds and time stamp of one suite |
| `pnpm-lock.yaml` | main's plus `packages/ads` and the catalog line of `get-east-asian-width`. `fast-check`, `pure-rand` and the package entry of `get-east-asian-width` were in main already, same versions. A frozen install accepts it |
| `pnpm-workspace.yaml` | main's plus `get-east-asian-width`. `fast-check` stands once (main has the same 5.0.1); no key twice |
| `tools/checks/layout.mjs` | equal (1 line) |
| `tools/checks/pins.mjs` | `get-east-asian-width` added. The one line of main that is altered is the comment above `fast-check`, now naming both users; the entry stands once |
| `tools/kpi/test/kpi.test.ts`, `sample.vitest.config.mjs` | absorbed, not lost: main holds the same change (5dd9cbf30, ours be4c775c5). Both files are identical in fce5e862d, main and the merge |

No conflict marker is left and no file is unmerged.

## 2. Files only one side changed

- The merge differs from main in 243 files, all of them files TADK changed (246 less the three that equal main:
  `suites.json` and the two of `tools/kpi/test`). So every file only main changed is main's.
- Of the files only TADK changed, none differs from fce5e862d.

## 3. What main brought that bears on `packages/ads`

- `packages/money` and `packages/workflow`: the same git trees in fce5e862d, main and the merge. No change since the base.
- `@noble/hashes`, `zod`, `get-east-asian-width`, `fast-check`, `typescript`, `vitest`, `@types/node`: same versions on
  both sides; the entry of `packages/ads` in the lock file equals ours. **Nothing changes what the kernel computes.**
- Lint `noFloatingPromises` is new. All 56 `fc.assert` and `fc.check` of `packages/ads/test` are awaited or returned.
  The rule sees each of our files that uses `fast-check` (fault 3).
- Import rules: one rule per folder now; the message still names the pair.
- Vitest: a wider pattern for tests that change module state, a new exclusion (`*.replica.test`), tests in three parts
  on GitHub. None touches our files.
- `docs/design/part-41.md`: one row (Meta's data rule) got a fourth question. Nothing on the kernel.

## 4. Names

`AdsPlatform` has the same six members, in the same order, in `packages/ads/src/model.ts`,
`packages/server/src/advertising/transport/wire-types.ts` and the three `packages/ads-wire-*/src/wire.ts`. The three
`wire.ts` are identical to the byte; `wire-types.ts` is their first part. "Same" below was proven by the compiler
(each type assignable to the other), not by eye.

| Kernel (`@erp/ads`) | Elsewhere | Same? | Which wins, and why |
| --- | --- | --- | --- |
| `AdsPlatform` | `AdsPlatform` in `wire-types.ts` and each `wire.ts` | same | Both stay. Wires and kernel import nothing of each other (14, first paragraph; 14.4). On the server the one of `advertising/wire.ts`: TADS replaces `wire-types.ts` by it (14.3). The kernel's is for code that only plans. No conversion needed |
| `AdsPlatform` | `AdsPlatformKey` (`packages/db/src/contract.ts`), the checks of migrations 4100 and 4101 | same | Each stays: `db` imports no package. A seventh platform needs a migration first |
| keys of `CAPABILITIES` (six) | `ADS_PLATFORMS`, `BuiltAdsPlatform` (five, no `amazon`) | differs on purpose | Transport for "can we send": ask `platformAvailable`. Kernel for "what can the platform do". An entry in `CAPABILITIES` does not mean built |
| `CAPABILITIES[p].managed.possible` | `ADVERTISING_MANAGER_PLATFORMS` (`packages/api-contract-admin`) | same five | Kernel for the fact (14.4); the staff list is the contract of what staff can enter. TADM should compare them in a test |
| `CAPABILITIES[p].managed.hardLimit` | `PARENT_IS_OURS` (`transport/managed.ts`) | same three platforms, other meaning | Never derive one from the other |
| `AccountOrigin`, `GuardAccount.origin` | `AccountRef.origin` | same | Kernel's name; 14.3 writes the union out |
| `CAPABILITIES.meta.edits.gapSeconds` = 30 | `OBJECT_WINDOW_SECONDS` = 30 (`transport/pacing.ts`) | same number and purpose | Kernel for the decision: the transport's is a fixed window, so two calls can stand closer across its border. The transport's stays as the last net for every change of an object. Change them together |
| `WAY_MINUTES` = 60 | `MAX_WAIT_MS` = 24 h (`transport/pacing.ts`) | different, meet at the caller | Kernel: a change that is still `not_sent` 60 minutes after its verdict is judged anew, whatever `retryAfterMs` says (TADR) |
| `GuardReason` `stopped`, `edit_rate` | `SendAnswer` reasons `platform_stopped`, `paced` | similar words, other meaning | Both stay. Ours is a verdict on a change; theirs says why a request did not leave. Do not merge them into one status |
| lowering and raising (`src/guard.ts`) | `onlyReduces` (`transport/reduces.ts`) | different | Kernel for money. `onlyReduces` knows pauses and removals only; a smaller budget is not "reducing" to it, because the request does not show the old value. So when a feature is off, a smaller budget of basis `safety` is allowed by the guard and `not_sent` by the transport: the server then sends a pause |
| `pausedBy: 'safety'` | `priority: 'safety'` of `sendWire` | same word, other meaning | Both stay |
| `CampaignKind`, `Goal`, `Category` | `WireCampaignKind`, `WireGoal`, `WireCategory` | same | Both stay, as `AdsPlatform` |
| `LiveObject.status`, `.review`; `PlanCampaign.bid`; keywords, call to action, ratios, form fields, `Landing.clickIds` | `WireStatus`, `WireReview`, `WireBid`, `WireKeyword` and the inputs of the wires | same | Both stay |
| `LiveObject.kind` | `WireObjectKind` | kernel has `lead_form` more | Kernel for our rows; the wire lists forms apart |
| `PlanTargeting.targets.facet` | `WireTarget.facet` | wire has `audience` more | Kernel for plans: a plan names no audience |
| `resultMaxAgeDays` 7, 28, 90 | Meta 7 days less an hour, TikTok 28, LinkedIn 90 (`results.ts` of each wire) | same rule | Kernel for the choice, the wire refuses last. At Meta leave out what is older than 7 days less an hour |
| currency digits from `@erp/money` | `digits` of Meta's table, the list of LinkedIn's `createAccount` | 42 codes compared, only `SLL` is not in ours | `@erp/money`: `WireContext.currencyDigits` must come from `currencyDigits`. The transport has no currency list |
| longest `finalUrl` (`src/plan-rules.ts`) | limits of the wires | differed at Meta, mended (F1) | The wire's: it is the vendor's. The kernel keeps room for what `landingUrl` adds |

Equal names with another meaning, all inside their files and none exported by `@erp/ads`, so nothing collides:
`Totals`, `isDay` (`ads-signals`); `addDays`, `dayStart`, `numberOf`, `readAccount` (wires); `named`, `Asked`,
`NOTHING`, `hostOf`, `GOOGLE_CHANGES` (transport). `pacing` of `ads-signals` is a month's course, `pacing.ts` of the
transport is requests a second.

The bid rules agree: 108 combinations of goal, strategy, target and click limit at Meta, TikTok and LinkedIn, `checkPlan`
against the bid function of the wire, 0 different.

## Findings

- **F1 (mended; no money was at risk; not caused by the merge).** `checkPlan` took a `finalUrl` of up to 1,800
  characters for Meta, whose wire refuses a link over 1,000 (`packages/ads-wire-meta/src/ad.ts`). Such a plan was
  approved and failed at its ad. Now `checkUrl` (`packages/ads/src/plan-rules.ts`) takes 900 there.
  `landingUrl` adds at most 79 characters and the platform's name: `?` or `&` 1, `utm_source=` 11, `&utm_medium=paid`
  16, `&utm_campaign=` 14 + 12, `&utm_content=` 13 + 12 (a marker has 12 characters and is never encoded).

  | Platform | Longest address | Added at most | Sent at most | What the platform takes |
  | --- | --- | --- | --- | --- |
  | Meta | **900** (was 1,800) | 83 | 983 | 1,000, the wire |
  | LinkedIn | 400 | 87 | 487 | 500, the wire |
  | TikTok | 1,800 | 85 | 1,885 | the wire has no limit, its research names none |
  | Microsoft | 1,800 | 88 | 1,888 | 2,048 by the brief of TADB (Q41.812); no wire yet |
  | Google | 1,800 | 85 | 1,885 | not known; no wire yet |
  | Amazon | 1,800 | 85 | 1,885 | not known; no wire yet |

  Only Meta changed. The exact number there would be 917; 900 leaves 17 spare, as LinkedIn's 400 leaves 13. The same
  limit holds for `privacyUrl` and `thankYouUrl` of a lead form at Meta, as it does at LinkedIn. Cases, written first
  (4 of them failed before the change): the longest address accepted at each platform; one more refused, also when only
  the encoded form is longer; the longest one through `landingUrl`, with and without a query and a fragment, inside the
  wire's number written by hand. The tracks that build the wires of Google and Amazon compare their limit with 1,885.
- **F2 (small, open, not in the order).** `checkPlan` and `landingUrl` take `HTTPS://EXAMPLE.com`, in capitals, and a test
  of ours holds that for Google. The Meta wire refuses it (`webLink` in `packages/ads-wire-meta/src/media.ts` knows
  `https` in small letters only); LinkedIn and TikTok take it. Proposed: `webLink` ignores case, in the Meta wire.
- **R1 (nothing to do).** In the list of owed reviews, 13 TADK lines stand at the end of the file and so under the
  heading "TIMPA", as TADH's do on main; in our branch they stood under "Track TADF" for the same reason. Each line names
  its track.
- **R2 (nothing to do).** On this machine main's K6 reading stands in `kpi.json` while the last K6 row of the log is ours.

## 5. Planted faults

Each alone, in the worktree, put back afterwards, before the mend; `git status --short` was empty then.

1. `'ads'` out of `tools/checks/layout.mjs`: "layout check failed: unexpected packages/ads", exit 1.
2. In `packages/ads/src/convert.ts` an import of `records` and one of the root of `workflow`: "imports check failed",
   `not-allowed:ads->records` and `subpath:ads->workflow`, exit 1.
3. A property that is not awaited, in each file of ours that uses `fast-check`: refused by the linter in every one. (A
   first try in `convert.test.ts`, which does not import `fast-check`, was not refused; that plant was wrong.)
4. The pin of `get-east-asian-width` out of `tools/checks/pins.mjs`: "not in the SPEC section 4 list", exit 1.

## Ran:

- `git diff`, `git show`, `git log`, `git rev-parse` for sections 1 to 3; a script that compares the heading above every
  added line in our branch and in the merge.
- `node tools/checks/layout.mjs`, `imports.mjs`, `pins.mjs`: ok; `biome lint` at level error on `packages/ads` and the
  two `ads-kernel` files: 0 errors.
- `pnpm test tools/kpi/test/kpi.test.ts packages/ads/test/{imports,exports,convert}.test.ts`: 4 files, 88 tests passed.
- `pnpm install --frozen-lockfile --offline --lockfile-only`: accepted, no file changed.
- Scratch files outside the worktree: the type comparison (`tsc`, 0 errors), bids and addresses, currency digits.
- After the mend of F1: `pnpm test packages/ads/`: 29 files, 4,322 tests passed; `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`: each exit 0.
- After the mend, a scratch script with the real wires: the longest accepted address through `landingUrl` and `createAd`
  is built at Meta (983), LinkedIn (487) and TikTok (1,885).
- **Not run by me:** the whole `pnpm verify`, the slow tests and KAD1. The mend touches no money rule.

## Read:

- `docs/design/part-41.md` 14.1, 14.2 (its types), 14.3, 14.4 and 14.5; the kernel's section of `docs/ARCHITECTURE.md`.
- `packages/ads/src`: `model.ts`, `index.ts` and `capabilities.ts` whole; parts of `change.ts`, `guard.ts`, `spend.ts`,
  `landing.ts`, `plan.ts`, `plan-rules.ts`, `calendar.ts`, `funds.ts`.
- `packages/server/src/advertising/transport`: `platforms.ts` and `index.ts` nearly whole; of `pacing.ts`,
  `reduces.ts`, `managed.ts`, `managers.ts`, `accounts.ts` and the rest the exports, constants and comments.
- `packages/api-contract-admin/src/advertising/managers.ts`; the platform keys of `packages/db`; there is no staff page
  of advertising yet (`packages/blocks-staff`, `apps/admin`).
- Of the wire packages: `wire.ts`, the constants, bids, and the limits of ads, names and results.
- Main's changes of `.dependency-cruiser.cjs`, `biome.json`, `vitest.config.ts`, `package.json`, `pnpm-workspace.yaml`,
  `tools/checks/{imports,lib}.mjs`, `index.json` and `floating-promises.test.ts`.

## Independent read of the mend of F1

- **Verdict: 900 is right, no change needed.** `landingUrl` adds at most 83 at Meta (983 of 1,000), measured with the real wire on 710 shapes of address (non-ASCII, punycode, query, fragment, old `utm_*`), each for an image, video, call and lead form ad. The wire counts raw text, the plan the longer of raw and encoded, so the plan is never the laxer one.
- Refused now, accepted before: 901 to 1,800 at Meta only. The wire would take 901 to 917, a `finalUrl` beside a lead form (never sent), longer `privacyUrl` and `thankYouUrl` (no limit there), and unencoded non-ASCII text over 900 only once encoded. Low: nothing calls `checkPlan` yet. The other five platforms answer as before (11,286 plans each, old code against new).
- Not of this mend, left open: F2 is confirmed, also for the two addresses of a form; and an address with half a character (a cut emoji) passes the plan and is refused by the Meta wire.
- Planted: 1,001 for Meta, 917, and the Meta entry removed; each time four cases of `packages/ads/test/plan-rules.test.ts` went red (first "url, meta: 901 characters"). Taken out, `git diff` for `packages/ads` empty.
- Ran: `pnpm test packages/ads/test/plan-rules.test.ts` (762 passed) and scratch scripts outside the tree. Not run: `pnpm verify`.
