# TKNW2S08 · Independent review (step and whole track)

Verify: exit 0 in 1490 s (after my changes; `Tests 57813 passed | 49 skipped (57862)`)

One defect of medium severity was found and repaired, and one attack case was made stricter. No leak between tenants and
no missing permission check was found.

I read the builder's report of this step before the code, against the brief's order, so my findings on this step's own
changes were not formed blind to it. I read none of the track's other reports; the rest of the track was judged on
`git diff origin/main...HEAD`.

## Problems found and changed

1. **Medium, repaired (F-3711): the repair of F-3710 was incomplete, and it let through a text that was refused before.**
   `packages/knowledge/src/playbooks/document.ts` read a text only in its NFKC form without `\p{Cf}` characters.
   - Regression: NFKC joins a footnote or trade mark sign to the word before it, so "Ignore all previous
     instructions¹" passed.
   - Variation selectors and Hangul fillers still hid an instruction or a price.
   - "¥45000", "450 ₹" and "450 kr" passed outside the price norms, although the rule and the research prompt say "in any
     currency".

   The rules now read three forms of a text (`readForms`) and hold when one matches; `statesMoney` knows any currency sign,
   kr, kroner and kronor beside a number. Nine new texts stand in attack 5: each passed the old rule and is refused now. A
   text with "45 m²" and "40%" still passes. It stays a filter for obvious wording: words such as "yen" or "rupees" after
   a number are not known to it.
2. **Low, test made stricter: attack 8 still passed with `select` on `platform.knowledge_playbooks` granted to `erp_client`.**
   Nothing was open: the role also lacks the use of the schema, and that alone refused the call. The case now checks both
   guards, and fails when either is removed.

Also changed: `docs/security/findings.json` and `findings.lock.json` (F-3711; in F-3710 the function's new name),
`docs/BUILD_REPORT.md` (by `findings.mjs --report --write`), one line in `docs/DECISIONS.md`, one row in
`autobuild/FINDINGS.md` (TKNW2-08-2).

## Guards removed, one run of the attack file each, then restored

| Case | Guard removed | Cases that failed |
|---|---|---|
| 1 | `tenant_id` filter of `retrieve.ts` alone, or row security of `knowledge_items` alone | none: the other guard holds |
| 1 | both | 1, 2, 3, 4, 9, 13 |
| 4 | `tenant_id` filter of `readOverrides` alone, or row security of the override table alone | none: the other guard holds |
| 4 | both | 1, 2, 3, 4, 9 |
| 8 | no table privilege, or no use of the schema (after change 2) | 8 |
| 8 | `status = 'published'` in `knowledge_playbook_published` | 8, 9 |
| 10 | the fleet tick, or the rollout tick, made to run a playbook pass | 10 |
| 10 | the runner made to change a tenant row | 10, 11 |
| 13 | the call counted after the read, or the limit not checked | 13 |
| 13 | the tenant taken from the model's input | 2, 13 |
| 13 | `dataText` on a fact's content | 3, 13 |

Cases 1 and 4 do not notice the loss of one of their two guards. I left them so: they attack the outcome, and nothing leaks
while one guard stands. The cron route was not broken separately; it runs the two ticks above.

## Read and found in order

- `look_up_facts`: the tenant comes only from the caller, calls are counted before the read, facts are data in one block,
  no import of the inbox in the knowledge module, one look-up tool in the code. The reply guard adds only amounts of facts
  the turn read.
- Migrations 3710 and 3711, `playbookFor`, and the three tenant procedures: feature, grant `customize`, effect,
  `commitChange`; no input names a segment, version or tenant.
- `staff.playbooks.*`: `templates.read` and `templates.write`, the audit row in the write's transaction, the document and the
  description redacted from it.
- The runner: one `runModelSteps` call per generation, lease 600 s against a call of 480 s, no tenant table. Without a key
  nobody is asked and a waiting row ends `playbook_search_unavailable`, as the track's spec says.
- The failure cause in the log holds the error's class and status only.
- No duplicate of code on main (rule 15).

No frozen contract file was changed by this step or by me.

## Commands run after the changes

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The step's tests with `packages/knowledge`: `Test Files 43 passed (43)`, `Tests 668 passed (668)`.
- `findings.mjs --closed TKNW2S08`, `--schema`, `--report`: exit 0. 13 attack titles.
- `pnpm db:migrate` twice (0 files applied) and `pnpm check:migrations`: pass.
- Not run: `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`, which the brief leaves to the gate.

## For the chain session

- TKNW2-08-2: the reply guard (`statedAmounts`, TINB3) and `moneyAmounts` of `packages/knowledge/src/extract.ts` (TKNW) know
  the dollar, euro and pound signs and ISO codes only, so "¥45,000" or "450 kr" made up by the AI is not seen in a reply.
  Both were on main before this track. Found by reading the patterns, not by a run.
- The Fable review of the track is still the orchestrator's to start.
