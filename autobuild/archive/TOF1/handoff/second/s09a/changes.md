# TOF1S09a before S07a to S08b: answers and plan changes

Read on 1 January 2027, by reading and `git merge-tree` only; no test was run. Places: **ours** = `claude/final-build-tof1-f-b` at `fcc87d3c56` with S06b uncommitted in the tree; **b23** = `claude/chain-f-bundle-23` at `8b77e0815d` (holds `7158ad2158`); **first half** = `claude/final-build-tof1-f` at `2d9da74c08`; **s07-e** = `claude/final-build-tof1-s07-e` at `f81329f09`.

**Verdict:** a split is sensible. S09a can be built right after S06b, once b23 **and the first half** are in our branch. What needs S07a to S08b becomes TOF1S09ab.

## Blockers

1. **The first half's S02, S03b and S04 are not in our branch, not in `main`, not in b23.** Ours split off at `12a80486`. S09a builds on `views/signup/{terms.ts,terms-section.tsx}`, `seatsInForce` (first half `packages/server/src/billing/index.ts:191`; used in `auth/instance.ts:625` and `procedures/members.ts:403`), `packages/server/test/auth/seats-in-force.test.ts`, and its gate names `e2e/signup-trial.spec.ts`. All exist only there. NOTES.md says "only the first half in this branch" is needed, and that is not so yet. That half's S05 is still to do.
2. **TUI26's first part is not in `main`** (`ebd0f9b280` ends at 5989). It is in b23.
3. **The runner issues the next step by itself.** `pick()` takes the first step in the order of the plan that is not final (`autobuild/ab.mjs:606`), and a passed gate calls `nextAction()` at once (`ab.mjs:957`). After S06b's review that is S07a. `replan` refuses while a step is in progress (`ab.mjs:814`). So: `ab.mjs pause` before the last gate of S06b ends, then the merges, the plan, `replan`, `resume`; and a second pause before S09a's last gate ends, until s07-e is merged.
4. **No command marks a step done that was built elsewhere.** After the merge of s07-e the track session has to write S07a to S08b as `done` in `autobuild/state.json` itself, else they are issued again and S09ab never runs.
5. **S10's check of the whole runs** looks for a commit with exactly the subject `TOF1S07a: review` (the same for each step). s07-e has `70ce66c48` "TOF1S07a: Kinds of record, held by the access policy" and no such one. The other session must be told before S07b is committed.

## 1. What needs the other steps

| What in S09a | Needs | From | Without it | Goes to |
| --- | --- | --- | --- | --- |
| `kindsKey` in `me.get`, `useConfigFollows` | `offerKinds`, `forgetOfferKinds` (`packages/server/src/limits/offer-kinds.ts`) | S07a | only with a second reading of the database for every `me.get`; kinds have no effect before S07a | S09ab |
| a colleague's open page reads anew after a payment | `kindsKey` | S07a | impossible | S09ab |
| "the same refusals and the same first use", with the small plan | `limits.enforce_quotas`, the exact count, `small-plan.test.ts`, `offers/support.ts` | S07b, S07a | impossible | S09ab |
| paid: "with every kind" | kinds in the access policy | S07a | features, limits and seats can be shown now | kinds S09ab, rest S09a |
| the text of `not_yet` on the staff page | the text itself ("Offers without an end cannot be saved yet.", `TOF1S08a.md:50`) | S08a | does not exist | S09ab |
| the refusal `not_yet` of `days` on the server | nothing technical | – | could go now, but then staff could publish an offer whose amounts and kinds do not hold yet; NOTES.md, "Landing S06a to S08b first", rests on this refusal | S09ab, with its text |
| features, limits, seats, menu, jobs; state; token meter; signup; pages of the signup | nothing | – | – | S09a |
| `tenant_offer_kinds` answers the kinds | SQL of 4201 only | ours | – | S09a |

**An orphan found:** the removal of `not_yet` for `recordTypes` (`packages/server-admin/src/procedures/trials.ts:358`) was S07a's; s07-e's handoff (`autobuild/handoff/TOF1/S07.md`) leaves it to "the other half of the track". No step has it. It goes to S09ab with its cases in `versions.test.ts:432-460` and the remark at `packages/api-contract-admin/src/contract.ts:1630`.

Nothing is dropped. S09a has Q42.107, 110 and 112; S09ab has Q42.108 and the rest of 107 and 110. The split costs one more gate and review (S09ab: about 65 minutes of tests, and a review). S09a, S09ab and S09b go into `main` together.

## 2. Files both change

- `packages/server/src/shell/locks.ts`: s07-e adds the import of `offerKinds` (line 8) and one line in `locksWithPages` (121); S09a changes `lockOf` (ours, `state === 'trialing'`, b23:49) and an import. A small conflict at most, no contradiction.
- `docs/DECISIONS.md`, `packages/i18n/locales/en.json` and `ar-XB.json` (other keys; `ar-XB` is made anew by its command), `tools/contract-frozen.json` (`pnpm contract:record` after the merge).
- `packages/server/test/offers/`: s07-e makes `support.ts` and its own tests; S09a makes `no-end.test.ts` only, with its helpers inside.
- In meaning: S08a may test the text of `not_yet`, S08b the seed's draft without an end as "given to nobody"; `not_yet` for `days` stays until S09ab, so nothing contradicts before. `tools/checks/offer-names.mjs` (S08b) will read `5998*` and the apps: S09a names no offer and no number of days.
- s07-e does not touch `trials.ts`, `signup.ts`, `allowance.ts`, `account.ts`, `me.ts`, `shell.tsx`. S08a and S08b do not exist yet: judged from their briefs.

## 3. What in the brief no longer fits

| The brief said | The code |
| --- | --- |
| TUI26's migrations 5990 to 5996; 5997 to 5999 free (NOTES.md) | 5990 to 5997; **5997 is taken twice** (`5997_closing_end.sql`, `5997_closing_end_idx.sql`) |
| 5998 free and above every file of TUI26 | yes in b23, `tui26-f` (`f471ebc91`), `tof2-e`, `tof2-f`. **At risk:** TUI26S07 may take "the next free number up to 5999" for a repair (`autobuild/steps/TUI26S07.md:28` there) and TUI26's spec claims 5990 to 5999 (`SPEC.md:358`). Reserve 5998 on the board |
| newest `billing_state` in 5990 | right: 0641:33 and `5990_workspace_end.sql:236-397`; the last block is at 384-390, the variable `v_ever_subscribed` at 319. **The body of 5998 starts from 5990** |
| newest `workspace_end` in 5996 | right (5990:423, then 5996:39) |
| `meter_note` only in 0670 | right: `0670_billing_meter.sql:123-230`; the condition is at 141-145 |
| "Its triggers stay" | **perhaps not.** `tenants` is written before `tenant_billing`; the triggers on the latter watch `trial_ends_at` and `past_due_since` only (0670:342-349). Without an end neither changes, so the month's row stays open until the hourly pass. If the month ends before it, `meter_due` (0670:373 on, which reads the month before too) may count use from before the first subscription. Found by reading, not by running. The brief asks for two tests first and allows the two triggers to watch `trial_offer_id` only if one is red. **This is my addition: please confirm it** |
| `useConfigFollows` compares some values | b23 `apps/client/src/views/shell.tsx:184` keeps `{userId, permissionsVersion, stage, personal}` and reads through `readConfigAgain()`; `personal` is the pattern for `kindsKey` (S09ab) |
| `me.ts` | b23 has `buildMe`, also used when a device opens, and new members (S09ab) |
| `seatsInForce`, `terms-section.tsx` are there | only in the first half (blocker 1) |
| the shared function may stand anywhere | `@erp/jobs` uses `@erp/db` only, so it stands in `packages/db/src`; added to "Owns" |
| no test of today changes | six files do; each is named in the brief with its sentence. `packages/jobs/test/account.test.ts:80` and `state-rules.test.ts` say the opposite of design 3.5 |
| nothing about modules | the texts `shell.modules.notInTrial` and `trialNote` speak of the end of a trial: not true without an end. New words are in the brief (my addition) |
| "No end. No card." | the first half has `termsNoEnd` and `cardNotNeeded` already; `next_offer` still falls to a general text |
| `signup.terms` answers `after: read_only` for every offer without a card | ours `procedures/signup.ts:471`; NOTES.md point 1 is in the brief |
| no word about a code that gives nothing | NOTES.md point 2 is in the brief as the optional `codeUnused`, without a reason (Q42.103) |

Readers of what 5998 changes: `billing_state` is used in migrations 0641, 0644, 0670, 3110, 5989, 5991 and 5997; none of them reads the offer's features or limits. On the server these are `middleware/allowance.ts:54-76`, `packages/jobs/src/account.ts:71-78` and `shell/locks.ts:49`; `allowance.ts`, `account.ts` and `locks.ts` are the same in ours and b23.

**Already done by somebody:** nothing. No `kindsKey`, no 5998, no optional `days`, no `seatsInForce` in `main` or b23.

## 4. Conflicts of the merges

`git merge-tree --write-tree`, in a copy of its own; the history was enough. S06b's uncommitted files were put on top for this.

- **ours with S06b × b23:** `autobuild/{PLAN_REVIEW.md,SPEC.md,plan.json,state.json}` (ours stay), `docs/DECISIONS.md`, `packages/server/src/procedures/billing.ts` (one block of imports: keep all), `tools/contract-frozen.json`. The same for `7158ad2158`, tried without S06b.
- **ours with S06b × first half:** `autobuild/state.json`, `docs/DECISIONS.md`, `tools/contract-frozen.json`.
- **then × b23**, besides the above: `apps/client/src/views/signup/signup.tsx` (5 places: the terms against b23's `signup-off.tsx`), `signup/trial-code.tsx`, `packages/server/src/auth/instance.ts` (accepting an invitation), `packages/server/src/billing/index.ts` (keep `seatsInForce` and `tenantLimitsAndEnd`), `packages/server/src/procedures/members.ts` (imports). **`instance.ts` is sign-in and membership: it has to be joined by meaning and reviewed independently** (CLAUDE.md, "Code").
- **then × s07-e:** `docs/{DECISIONS.md,KPI_LOG.md}`, `docs/contracts/permissions.md`, `packages/config/test/fair-use.test.ts`, `packages/server/src/{access-explain.ts,ai/actions.ts,inbox/ai/reply/job.ts,inbox/ingest.ts,inbox/records.ts,inbox/sweep.ts,jobs/records-import.ts}`. s07-e starts from `00164761ed`, before our review of S06aa changed 4201 in place: local databases are made anew after that merge. S07b is not finished, so this list can grow.
- ours × `main`: `docs/DECISIONS.md`, `tools/contract-frozen.json`.

Order: first half, then b23 (or `main` once b23 is in it), then S09a; s07-e after it.

## 5. Changes of `autobuild/plan.json`

The script below makes them from today's file. `ab.mjs validate` on a copy: **valid, no errors**. The old step list had Q42.108 in S09a; it is in S09ab now.

- **Order:** S06aa, S06b, **S09a**, S07a, S07b, S08a, S08b, **S09ab**, S09b, S09c, S10.
- **S09a:** `depends_on` `["TOF1S06b"]`; `covers` without Q42.108. The check of `kindsKey` moves to S09ab word for word. The first check also asks for 5997 and the first half. New: `not_yet` of `days` is still there, and `codeUnused` is in the contract. The long test line also runs `packages/runtime/` (one of its tests holds the words that change). `protect` gains the other session's ground and S09ab's files; `packages/config/src/features.ts` is inside `packages/config/src` now.
- **S09ab (new):** `depends_on` `["TOF1S09a","TOF1S07b","TOF1S08a","TOF1S08b"]`; `covers` Q42.107, 108, 110. S09a's checks with its own file names, its report, `not_yet` gone, `kindsKey`, all six parts, and `e2e/admin/plans-offers.spec.ts` as well. `protect` is S09a's old list, and all migrations.
- **S09b:** `depends_on` `["TOF1S09ab"]`.
- **S10:** the third group of the whole runs also names TOF1S09ab.
- No check is weakened or dropped.
- Text to change with it: `TOF1S09b.md:5` ("Depends on: TOF1S09a") and its reading list, which also names the closing block of S09ab; `TOF1S10.md:55` names S09ab among the changes of permissions and money; `TOF1S08a.md:50` says "S09a removes the last one": S09ab does; the comments at `trials.ts:357` and `contract.ts:1612, 1630` name old steps and go with the lines.

```python
import json,copy
f='autobuild/plan.json'; p=json.load(open(f)); S=p['steps']; by={s['id']:s for s in S}
a=by['TOF1S09a']; old=copy.deepcopy(a)
n=copy.deepcopy(a)
a['depends_on']=['TOF1S06b']; a['covers']=['Q42.107','Q42.110','Q42.112']
kk=[c for c in a['checks'] if 'kindsKey' in c['cmd']]; assert len(kk)==1
a['checks'].remove(kk[0])
first={"cmd":"test -s packages/db/migrations/platform/5990_workspace_end.sql && test -s packages/db/migrations/platform/5997_closing_end.sql || { echo \"TUI26's first part is not in this branch\"; exit 1; }; grep -q 'seatsInForce' packages/server/src/billing/index.ts && test -s packages/server/test/auth/seats-in-force.test.ts && test -s apps/client/src/views/signup/terms-section.tsx && test -s e2e/signup-trial.spec.ts || { echo 'the first half of the track is not in this branch'; exit 1; }","timeout_s":30}
a['checks'][0]=first
a['checks'].insert(3,{"cmd":"grep -q \"path: 'days', code: 'not_yet'\" packages/server-admin/src/procedures/trials.ts || { echo 'an offer without an end can be saved before TOF1S09ab'; exit 1; }; grep -q 'codeUnused' packages/api-contract/src/contract/signup.ts || { echo 'nothing says that a code was not applied'; exit 1; }","timeout_s":30})
for x in a["checks"]: x["cmd"]=x["cmd"].replace("pnpm test packages/jobs/ packages/config/ apps/ tools/seed/","pnpm test packages/jobs/ packages/config/ packages/runtime/ apps/ tools/seed/")
a['protect']+=["apps/admin","packages/server-admin/src","packages/api-contract-admin","packages/server/src/limits","packages/records","packages/config/src","packages/server/src/procedures/me.ts","packages/api-contract/src/contract/me.ts","apps/client/src/views/shell.tsx"]
a['protect'].remove("packages/config/src/features.ts")  # inside packages/config/src
n['id']='TOF1S09ab'; n['title']='An offer without an end, with its amounts and kinds'
n['why']='From here on staff can offer what the steps before built: permissions and money; opus at high here and once more on Fable before the merge.'
n['depends_on']=['TOF1S09a','TOF1S07b','TOF1S08a','TOF1S08b']; n['covers']=['Q42.107','Q42.108','Q42.110']
c=n['checks']
c[0]={"cmd":"test -s packages/server/src/limits/offer-kinds.ts && test -s packages/server/test/offers/small-plan.test.ts && grep -rq 'start-free' tools/seed || { echo 'S07a, S07b or S08b is not in this branch'; exit 1; }","timeout_s":30}
c[1]={"cmd":"test -s packages/server/test/offers/no-end-limits.test.ts && test -s packages/server/test/offers/no-end.test.ts","timeout_s":30}
c[2]={"cmd":"if grep -rn 'not_yet' packages/server-admin/src/procedures/trials.ts packages/server-admin/test/trials packages/api-contract-admin/src/contract.ts apps/admin/src/routes/trials; then echo 'an offer without an end or with kinds is still refused'; exit 1; fi; if grep -n 'cannot be saved yet' packages/i18n/locales/en.json; then echo 'the text of the refusal is still there'; exit 1; fi","timeout_s":30}
for x in c: x['cmd']=x['cmd'].replace('reports/TOF1S09a.md','reports/TOF1S09ab.md').replace('e2e/signup-trial.spec.ts e2e/signup.spec.ts','e2e/signup-trial.spec.ts e2e/signup.spec.ts e2e/admin/plans-offers.spec.ts')
n['protect']=[*n['protect'],"packages/db/migrations"]
n['protect'].remove("packages/db/migrations/tenant")
by['TOF1S09b']['depends_on']=['TOF1S09ab']
for x in by['TOF1S10']['checks']: x['cmd']=x['cmd'].replace("'TOF1S09c TOF1S09a TOF1S09b'","'TOF1S09c TOF1S09a TOF1S09ab TOF1S09b'")
S.remove(a); i=[s['id'] for s in S].index('TOF1S06b'); S.insert(i+1,a)
j=[s['id'] for s in S].index('TOF1S08b'); S.insert(j+1,n)
json.dump(p,open(f,'w'),indent=2,ensure_ascii=False); 
print([s['id'] for s in S])
```

## Not verified

- Whether the gap of the token meter is real (read, not run).
- 5998 on all of the about 580 branches: looked at were `main`, b23, TUI26, TOF1 and TOF2.
- S08a and S08b (they do not exist), S07b's final form, S06b after its gate and review.
- The first half as a whole: its S05 is open.
- The new checks were not run; only the plan was validated.
