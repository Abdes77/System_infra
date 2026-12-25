VERDICT: NO BLOCKER in the assistant's gate, rows, hidden fields or permits. One MEDIUM join defect at b182a64cf9 (four tables missing from the workspace export), already corrected in the staged third merge; four LOW points, two of them corrected in the tree.

Reviewed by reading only: 87cad1da93 (main 8976146039) and b182a64cf9 (bundle 2, 0322dd3d4e). No test, build, server, database command or pnpm was run, so nothing here says that a suite is green.

## Findings (lines at b182a64cf9)

### M1. MEDIUM, join, corrected but not committed: the export leaves out payments and the assistant's settings
`packages/server-admin/src/lifecycle/export-columns.ts:22` (`TENANT_COLUMNS`) came with bundle 2. It has no line for `payments`, `payment_refunds`, `payment_events` (main) or `assistant_settings` (the track). `export.ts` writes named tables only.
- Case: a workspace has taken payments and staff export it. The archive has no payment, refund or payment event; `manifest.json` names the four tables under `leftOut` with `column: null`. The customer loses data in the export. It fails closed: nothing leaks.
- `packages/server/test/export/export-secrets.test.ts:545` compares the list with the catalog and must be red at this commit.
- Correction: name the four tables; keep `payments.pay_token_hash` and `payments.session_url` in `COLUMNS_LEFT_OUT`. The staged third merge does exactly this. The matching expectation at `export-secrets.test.ts:618` (`'payments.session_url'` beside `'files.bytes'`) is changed in the tree but NOT staged: it has to go into the same commit.

### L1. LOW, open: the card of a module setting does not say what a reset leads to
`packages/server/src/assistant/rules/settings.ts` (`module.set`, `module.reset`, both `always`). The two merges put `ai.sends` (what of the knowledge base may go to a model) and `voice.keep_recordings` behind these rows.
- Case: `ai.sends` is `off`, and an administrator is shown the assistant's card "Reset a module setting. Module: knowledge. Key: ai.sends". Nothing on it says that the value becomes `public`, so that public facts and the profile go to the model again. `module.set` shows the raw key and value (`ai.sends`, `all`).
- Not a hole: D4 names `settings.module.*` as `always`, the `customize` grant is needed, a person confirms, and staff signed in as a member are refused for the recordings key.
- Correction: a `card` for both rows with the setting's `labelKey`, the value now and the value after (the inherited one for a reset). Alternatively, refuse `ai.sends` through the assistant and record that in DECISIONS.

### L2. LOW, corrected but not staged: a namespace listed twice
`packages/i18n/test/i18n.test.ts:28-56` expects `'assistant'` twice (since 87cad1da93; every parent has it once). `en.json` has the key once, so the case "has the namespaces" must be red. The tree removes the second one. This corrects a join and weakens nothing. It must be committed.

### L3. LOW, corrected in the staged merge: contract records named a review that did not exist
`docs/DECISIONS.md:14898` and `:14919` (tenancy.md 1a34143e and 9017299c) name `autobuild/reports/TAS8closing2.review.md`, which is in neither commit. The first line also turned chain F's merge line into a change record. The staged DECISIONS has other lines for both hashes, naming FR17 and chainfrepairs22, and the staged tenancy.md still hashes to 9017299c. I did not check that those two reports cover the text.

### L4. LOW, main's own code: a second reading of "busy"
`packages/server/src/routes/payments-pay.ts:138-155` tests `TenantBusyError` and `isWriteHeldUp` itself instead of `busySeconds` (`middleware/busy.ts:15`).
- Case today: a save held up by a restore's swap answers 503 on the pay page and 429 everywhere else. The retry time is 5 seconds in both, and nothing is stored in either. A third kind of "busy" added to `busySeconds` would be a 500 here.
- Correction: ask `busySeconds` there; it belongs to the payments track, not to this merge.

## 1. Rows
13 client procedures are new. I read each handler, and every class is right.

| Procedure | Class | Why it holds |
| --- | --- | --- |
| `knowledge.profile.get` | read | honours `ai.sends`; no write, no outside call |
| `knowledge.profile.update` | always | the card is hidden for a logo id |
| `payments.account.get` | read | stored state only; Stripe is not asked; no account id in the answer |
| `payments.account.disconnect` | always | only our row becomes `closed`; Stripe is not told |
| `payments.account.connect`, `payments.refund` | never | outside provider, money |
| `shell.module` | never | asks Stripe for prices |
| `voice.transcribe`, `.speak`, `.recordingList`, `.recordingRemove` | never | provider, private sound |
| `portalUsers.resetSignIn`, `signin.policyLoosen` | never | sign-in |

- Only the text changed on `knowledge.items.create` and `.update`. The closed lists of `tools/checks/assistant-actions.mjs` are unchanged.
- Routes: the pay token is taken out of log lines and reported errors, and `/api/pay/*` has its private headers and its limit of 60 a minute. The payments hook checks the signature before anything is read or written and logs only the event type. Neither route is offered to the assistant.
- Reactions: no new reader of record events in `packages/server/src`. The workflow reaction counts `running`, `waiting` and `paused` runs, so bundle 2's paused runs are covered; update rules through a link are covered and have a test. Payment purposes: none is defined yet. The first one that reads or writes records needs its own look.

## 2. Gate
- One gate, `middleware/gate.ts`, for both doors, in the order stage, feature, access, grant, quota. Main's `billedBeyond` moved into it, and the inline copies in `rpc.ts` are gone. `freshAccess` is made in the callback both doors use, and `runAction` keeps `toModel` on it.
- `api-keys/stage.ts:270` asks the quota without `billedBeyond`. This cannot matter today: only `publicApi` procedures get there, and none has the quota `ai.tokens_month`.
- No other second copy found; L4 is the exception.

## 3. Hidden fields and sign-in rules
No finding. `ctx.policy` is already the effective policy, so find, resolve, names, cards, run and permits all get bundle 2's rule on defaults that read a hidden field. `hidden-rules.test.ts` covers reading, the card, publishing through both doors and `freshAccess`. The permit files are unchanged. The sign-in procedures stay `never`.

## 4. Joins
- Every file changed on both sides was compared with both parents: no work lost. The findings are complete, and suites.json has the newest reading of each suite. No JSON file has a double key.
- All 54 frozen hashes match their files. permissions.md differs from each side only by clause 5.7; tenancy.md is F's text plus main's `door_*` rows and the joined §1.7.
- `lifecycle/delete.ts` keeps F's text with main's deletion of `payment_accounts`. Every job names its `account`; the four payment jobs say `records`, which fits, because they record what has already happened.
- What the joins missed is M1 and L2: lists that must name what the other side added.

## 5. Tests
No test was skipped, weakened or loosened by hand, and no limit was raised. The a11y floor went up from 31 to 33. The new `setTimeout` lines came with main and bundle 2. suites.json still holds red readings for `test:e2e`, `kpi:k1`, `kpi:k2` and others; the merges carried them over and did not cause them.

## Not looked at
- Whether any suite passes.
- The inside of main's payments, voice, experiments and sites code and of bundle 2's sign-in, lifecycle and jobs code, beyond what the five questions touch.
- Screens and browser tests, except for skips and timeouts.
- Migrations, except for the tables and grants named in the contracts.
- The third merge (d62abd3e16), except for the corrections named above.
