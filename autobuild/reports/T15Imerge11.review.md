VERDICT: APPROVED

Merge 273fd8ae2c (5b14c53533 with main b7b7de539b; base 287ac68c80), 44924679e8 and efa3c9a428. Nothing of either side is lost, doubled or weaker; no change to the merge is needed. By reading, git and small node scripts only: no test, typecheck, lint, build or database command was run by me. Two pure checks were run on efa3c9a428: `neutral-words` ok, `automations-registered` ok.

## 1. The join
- **Blobs by script**, all paths of base, both sides and result: 395 changed by ours alone, 946 by main alone. Each is that side's blob, except the 52 run files of TUI02 and TUI09 (50 in `steps`, 2 in `failed`), which are main's blobs again, as the hand-back says. No path changed that neither side changed. `git diff --diff-filter=D b7b7de539b efa3c9a428` is empty: our pull request deletes nothing on main.
- **32 paths changed by both.** Four are ours whole (`plan.json`, `state.json`, SPEC, PLAN_REVIEW). 21 are exactly ours + main's - base per line. The other seven differ only in the merge line of DECISIONS, the count sentence of OPEN_QUESTIONS, two test titles, and a comma or `&&` in `client-role.extras.json`, `testing.ts` and `billing/support.ts`.
- **Joined by hand**, read against git's own automatic merge. `isolation/world.ts`: our draft, posted invoice and payment stand whole, then main's `automation_units`; both sides' fingerprint entries are there. `testing.ts` and `billing/support.ts` filter out `invoicing.core` and `automations.*`; neither filter became wider.
- **Counts:** registry 66 restore, 75 keep (70 + 2 + 3), 2 counters, 9 transient, 8 guard, as the test says. 301 grants, none twice. No JSON key twice in `en.json` and `ar-XB.json`. 97 + 1 + 3 = 101 open questions, all named in the sentence.
- **Limits and checks:** `vitest.config.ts`, `package.json`, `.dependency-cruiser.cjs` and `suites.json` are main's; main's changes add rules or raise a minimum (217 to 237). Frozen: only main's `packages/config/test/contract/helpers.ts`; its recorded hash is right.

## 2. Main's new rules and our code
- **Migrations:** 5980 to 5989 and 4400 to 4402 meet no number of ours (1520, 1521) and touch no invoicing object. `automation_units` has `tenant_id` first and `tenant_fn.protect`. The new functions I read (5986, 5988, 5989, 4401) are definer functions with `pg_temp` last, revoked from public; none reaches invoice data.
- **Permissions:** main changed nothing in `packages/permissions`, `packages/records`, `docs/contracts` or `test/contract` but the helper above. `system-importers.allow.json` keeps our three files.
- **Automations (part 44):** `invoicing.recalc` asks no model and has no schedule, so it needs no registration; it stays `gated`, on the queue `automation`, account `records`.
- **`/settings/modules`** draws the registry only; `invoicing_settings` is per company, so nothing is missing there.
- **Undo blocks:** `invoicing/settings.test.ts` uses `vi.mock`, which `vitest.config.ts:90` takes as a reason for a process of its own. Allowed; that answers point (3) of order 1086 (cost: about 2 s).

## 3. The two test repairs (44924679e8)
- **`invoicing-upgrade.test.ts`: as strong.** `ensureFeatures` puts three rows in `platform.features`, as `pnpm seed:platform` does; no assertion changed. It hides no product fault: `unknown_feature` is about the seed, not the upgrade. This also answers point (2) of order 1086.
- **`formulas.spec.ts`, QU05.28: stronger.** Before: no rules editor on `company`. Now: the one stored rule is shown on `company` with no button at all (`RulesEditor.tsx` draws every button only with `tools`), and `contact`, which has no rule, still shows no editor. The last `toHaveCount(0)` also proves that the type was switched. The blob equals T15U's. No browser has run it here.

## Findings
- **F1, low, process.** `autobuild/steps/NEEDS.md` line 53 still removes main's run files at every merge. Followed once more, it brings back what this merge repaired. Correct it before merge 12.
- **F2, low, main's.** T15I-M11-1 (`advance-notices` beside `ended-debt`) is plausible from the code: one stored cursor. It can make a whole verify red without a fault of ours.
- **F3, info.** `tools/test/count-baseline.json` keeps main's title of the contract test, so `count.mjs --compare` will call it lost. No gate runs it.

## 4. Tag `financial` (order 1086, for T15IS17)
**Recommendation: yes, tag these 17 fields, in T15IS17, before the types reach main.**
- `invoice`: `net_total`, `tax_total`, `total`, `net_total_base`, `tax_total_base`, `total_base`, `paid_amount`, `credited_amount`, `open_amount`
- `invoice_line`: `unit_price`, `net_amount`, `net_base`; `invoice_tax`: `taxable`, `tax`, `taxable_base`, `tax_base`; `product`: `unit_price`
- Not: `discount_percent`, `exchange_rate`, `tax_rate`, `quantity`, `payment_state`, texts, dates. They are no amounts, and part 17 tags none of their like.

**Why.** Nothing in REQUIREMENTS forbids it; section 6 asks for field-level rules. `part-15.md` is silent, an omission: `part-17.md` D9 says "prices and amounts carry the field tag `financial`" and tags the same columns of the supplier invoice; `part-16.md` tags values and costs. The 17 are exactly the money fields that `viewer` already hides one by one. Leaving out `product.unit_price` would show the price that the hidden line price is made of. On main no template field has a tag; `deal.amount`, `quote.total`, `quote_line.unit_price` and `quote_line.amount` have the same gap (see Open). Payments are no record type; they follow `paid_amount`, so its tag covers `payments.list`.

**Who loses sight: no shipped role.** No role of the template has `tagRules` or `tags`. `admin`, `finance` and `sales` keep every figure (`sales` has no `post` anyway). `viewer` hides the same 17 already; keep its explicit entries. The template has no portal role; one of the tenant loses something only by its own rule.
- **Warning for T16C and T17O.** `part-16.md` 4.6 says of `sales`: "`financial` fields hidden". Written as role-wide `tagRules`, `sales` could no longer see or write the required `unit_price`: no draft line, no `calculate`. It must be `TypeRule.tags` or `fields` on the stock types only. T16C's branch now uses `fields`, which is right. `warehouse` may use `tagRules`.

**What a role that hides by the tag gets** (code there, no change needed; K2 case 6 holds it for a tag on two fields):
- `calculate`: FORBIDDEN (`NEEDED`), so `useCalculation` gives an error and no figure. `payments.list` and void: FORBIDDEN.
- Post: allowed with the right `post`. With `expectedTotal`: `hidden_field`; without it, posted, the answer without amounts. `hooks.ts:814` says "always send it": a screen without a calculation must leave it out or not offer posting (for TUI12).
- Credit: FORBIDDEN (`seesCopied`). Recording a payment: allowed; refusals say only `hidden_field`.
- `readonly` by the tag: figures are seen, but a line cannot be drafted, because its price is required.
- `recalc` reads as the system: unchanged. The schema comparison in `post`, `payments` and `recalc` uses `toSchemaView` on both sides, so tags give no false `stale_version`.
- A tenant's formula over a tagged field takes the tag too; one that cannot be planned takes every tag. With the first tag this starts to hold in every CRM workspace.

**Offline copy.** A tag takes the value off the device for everyone, `admin` too (permissions.md 5.3, 5.6). `device.copy` and `offline.use` are off unless granted. The cost, by reading: no totals and prices offline; no stored labels of the four types (invoice number, product name); an existing line edited offline asks for its required price again (`missingRequired` on a stripped value). T16C and T17O tag a field of `product` in any case, so its labels go anyway. Acceptable; the label repair of order 1086 is a step of its own. A queued offline write still holds a typed price, sealed, although 5.6 says tagged fields are never stored: not this track's.

**Upgrade.** The four types are not on main, so no tenant holds them untagged. Tagged now, types, tags and role rules arrive together and nobody loses a figure. A tenant's own role has no rule on the new types, so its `tagRules` starts to count when it is given one. Tagged after release, the same change would hide figures from tenants' roles without a word. No migration; ids unchanged.

**Cases a test must hold**
1. Template: the 17 and no other field of the four types carry `['financial']`, and every money field of them does (computed from the template, so a new money field without the tag fails).
2. K2: admin's rules with `tagRules: { financial: 'hidden' }`: none of the 17 values or ids in get, list, filter, sort, totals, CSV, search, history, audit log, change feed, comments, assistant, API key. `calculate`, `payments.list`, void and credit FORBIDDEN; posting without `expectedTotal` works and shows no amount; a right and a wrong `expectedTotal` get one answer.
3. The same by `TypeRule.tags` on `invoice` alone: the invoice's nine are hidden, `product.unit_price` is seen.
4. `sales`, `finance`, `admin`: same answers as before for draft, `calculate`, post and credit with `expectedTotal`, payments. `viewer`: the same hidden set.
5. `device.open` and `offline.check`: `offDevice` names the 17 (and `standard_cost`, `purchase_price` when merged); a stored row loses the values, for `admin` too.
6. Upgrade: a tenant whose own role has `tagRules` on `financial`: the plan has nothing to choose, no field of its own changes, and given `read` on the invoice that role sees no amount. A tenant's formula over `invoice.total` is hidden from it too.
7. The K2 role `tagged` replaces a field's tags with its own (`part-15-invoicing.test.ts:279`): make it `[...tags, TAG]`.

Open: T15IS17 is a change of permissions: the 17 tags need the independent review of CLAUDE.md, and T16C, T17O and TUI12 must be told (the `sales` warning, `expectedTotal`)
Open: `deal.amount`, `quote.total`, `quote_line.unit_price` and `quote_line.amount` have no tag; live tenants hold them, so tagging them is an order of its own, with a word to tenants
Open: correct line 53 of `autobuild/steps/NEEDS.md` before the next merge (F1)
Open: exit codes and test counts of the hand-back are its author's; full verify, K1 to K7, isolation and browser suites (QU05.28 among them) are owed
Open: the drafts for T15IS16b and 17 need a fresh fit (hand-back, doubt 1); not judged here
