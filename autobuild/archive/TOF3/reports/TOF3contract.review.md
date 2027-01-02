# TOF3contract: review of `docs/contracts/tenancy.md`, section 3

Independent review of one frozen document, by a reviewer who did not see the work. Nothing but this report was written.

**Verdict: accepted.** Every row the track changed or added says what the function that stands last in `packages/db/migrations/platform` does, no join lost or changed a row or a sentence unsaid, no function is missing by the document's own practice, and no promise of tenant isolation is weaker. Two sentences are a little behind the code and two could be more exact; none of them misleads about access, and none has to be changed before the merge.

## What was compared

The changed frozen file is `docs/contracts/tenancy.md` (full path from the root of the repository), at these states:

| State | sha256 |
| --- | --- |
| TOF3S09, merge `4f455e4cd7`: rows `billing_state` and `workspace_end` | `820adfdc95d0dd22ba29118636f675e7695e33ad50cd78ba54a2fc90103f43ac` |
| merge `1361603336`, parents `d740654a21` (`936250ee8dbc6c8608395fa1ff9f9f14b8454cc1c77b4e7755c110ce607b5200`) and `468f041ce8` (`0fb9db88c55a588f1f369ce17de594f1d258ce44c354d68a0bac864614537341`) | `6e24b9ff23efe1e5372dc9a9940c824218e6ff9768d0726200799fbeb6bc67c5` |
| merge `9bcf46ff55`, parents `6e2821e472` (the state above) and `4f455e4cd7` | `88003bfc447538245b83456c0073c07edb1025d9b7a44744d6b7a7fcaadfb50a` |
| merge `ed16ffbbe4`, parents `9bcf46ff55` and `aa3fd27a38` (`21d3deaaf0e99af18fc12f7667e637c8a3d9c67408523c59bb3a23111c60ba2b`, also `origin/main` at `95b113c9f6`); the same file at the head `7f31562280` | `a6ba5ba1d54ac6ea08f2ee8fbcd44286e6aa1cd812bbea72c6d1e40ad015c05f` |

**The rows against the code.** Arguments, answer, error codes and conditions of:

- `trial_offer_resolve`, `signup_set_offer`, `signup_mark_trial`, `signup_offer_mine`, `signup_offer_release`: body of `4242`.
- `signup_take_place`, `signup_offer_close`, `signup_offer_undo`, `signup_place_lost`: body of `4243`. The numbers (100 and 70 minutes; 3 and 10 places held; 6 and 60 taken in a day) are those of the code.
- `billing_state`: body of `6190`. The offer after a plan applies in every state but `closed`; rule (5) is not asked for it, rule (2) fits whenever `past_due_since` is set; a subscription that becomes `active`, `trialing` or `past_due` empties `left_subscriptions`.
- `workspace_end`: `6190` keeps the body that stood, `6009` of main with its last paid day by `6002`, as `platform.workspace_end_by_plan`, and asks it. For a tenant on an offer after its plan that is not closed, every date and `pay_opens_days` are null and the flags false. `ends_at` and `would_end_at` are not set by the wrapper: the body gives them only while a subscription is current, and then there is no such offer. `keep_days` and `TENANT_NOT_FOUND` come from the body. `6011` replaces neither function.

**The joins**, sentence by sentence against the parents and their base.

- `4f455e4cd7`: against `d740654a21` only the two rows named in its record line differ, each by the sentences about `6190`.
- `1361603336`: against main eleven rows differ, all of them the track's: the nine of the offers, `billing_state`, and `meter_open` (migration `5998`). Against the track only main's text was added. No other line, as the record says.
- `9bcf46ff55`: the two rows of `6190`, nothing else.
- `ed16ffbbe4`: main's changes in `signup_create`, `provision_tenant`, `workspace_end` (the body of `6009`) and `hostnames_connected` are in. In `workspace_end`, which both sides changed, both stand.
- Head against `origin/main`: eleven rows, all in the table of section 3. Nine are the rows of the offers (three changed, six new), the other two `billing_state` and `workspace_end`; `meter_open` is the same on both sides now. No row of either side is lost.

**Functions that are not in the table.** The introduction gives rules for every function of `platform_api` and does not say that the table lists them all; on main it names about a third. New on the track and not in it: `offer_price`, `signup_set_offer_price`, the `tenant_price_*` functions, `tenant_prices_due`, `subscription_left_behind` and the trigger function `left_subscriptions_over`. Main leaves out their neighbours in the same way (`offer_get`, `signup_set_price`, `plan_price_*`, `tenant_held_price`, `tenant_take_offer`, `tenant_next_offer`, `billing_current_subscriptions`, and the trigger function `meter_limits_changed`, which also nobody may call). So nothing has to be added. The rules of the introduction (`security definer`, the `search_path`, the rights) were read in the new functions of `4240`, `4242`, `4243` and `6190` and hold.

**Tenant isolation.** No sentence of sections 1, 2 and 4 to 10 is changed by the track, nor the introduction of section 3. The changed rows promise nothing less: `signup_offer_mine` answers ids of the same person alone, and the sentences on `6190` go by the one tenant that is asked about.

## Findings

| Weight | Row | What | What it should read |
| --- | --- | --- | --- |
| Low | `meter_open` | The words in brackets give only the case of `5998`. Since `6190` the use on an offer taken after a plan is free as well. The rule itself is right, because it points to `billing_state`. | instead of "(migration `5998`: what it uses before its first subscription is free, as in a trial)": "(migration `5998`: what it uses before its first subscription is free, as in a trial; and migration `6190`: what it uses on an offer it took after its plan had ended, a debt or not)" |
| Low | `signup_offer_close` | "is true from then on" is not for good: `signup_take_place` opens the signup again when it takes a place for it. | "`signup_place_lost` is true from then on, until `signup_take_place` takes a place for it again, and the place stays held until it is given back or runs out." |
| Very low | `signup_set_offer` | The place the signup holds itself is not counted against it; the row does not say so. | instead of "has a free place, is for the signup's plan": "has a free place (one the signup holds itself counts as free), is for the signup's plan" |
| Very low | `signup_take_place` | The places of 24 hours are counted by signups: those made in that time that took a place, each once. | after "and one address 60 over all": " (counted are the signups made in those 24 hours that took a place, each once)" |

The contract was not changed. Whoever takes these words in makes a change of its own, with its own record line.

## Not verified

- No test was run; the functions were read, not called.
- The whole text of `workspace_end` and `billing_state` that main wrote before this track was compared for loss, not judged again against the code; of it only what `6190` touches was.
- The other rows of main (`signup_create`, `provision_tenant`, `hostnames_connected`, the websites and the hosting calls) were compared with main's text only.
- The bodies of `4246`, `4248` and `4249` were not reviewed here; only their names and rights were looked at.
