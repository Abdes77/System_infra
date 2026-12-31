# Review: T07D merge of main (T21B, TOBX, TS7D), offline working-set filters over computed fields

Independent review (docs/REQUIREMENTS.md section 12) by a separate Opus session that did not see
the work (session_016VpDmkcgKUp2UhvQEn6Nyf, 18 December 2026). It read the fix as a patch on top
of the branch and main, the code of both, and did not run the merged tree. Its answer, as given:

I approve the patch: I found no MUST findings, meaning no permission leak and no merge blocker.

1. **`hiddenFromSomeReader` (`settings.ts`)**: for each role, it now gives the same hidden set the
   record store uses for a member holding that role, after `effectivePolicy`.
   - **Several roles:** a member's combined policy hides only fields that all of their reading
     roles hide. Anything hidden from the combined member is also hidden for every one of their
     roles that can read the type, so no combination of roles hides something no single role hides.
   - **The reverse can happen:** a computed field over X and Y, where one role hides X and another
     hides Y, is visible to a member holding both but hidden per role. The check then refuses a
     filter that member could use: the safe direction, and it fits the "every reader" rule.
   - **`ctx.schema`:** the right schema; the three writes are refused in previews and support
     sessions, so it is the published schema, the one the device's later `records.list` uses.
2. **`filterIssue`**: it accepts what `records.list` accepts. A field computed on read is
   `unknown_field` whether or not it is hidden; a hidden stored computed field is `unknown_field`;
   a visible stored field being recalculated is accepted, as intended; a formula that does not
   plan is treated the same on both sides. The only difference is which error comes first when a
   filter has several faults (stricter, never looser). `offline.policy` never shows a member a
   filter naming a field hidden from them, because `readablePolicy` reads the effective
   `ctx.policy`.
3. **Tests**: sound; cases 1 and 2 fail without the fix; in case 4 the `x_yearly` part fails
   without it and the `x_amount2` part already passed (`ctx.policy` was already effective on
   T07D); case 3 is the positive control.
4. **Rest of main's offline code**: nothing else exposes record data or needs `effectivePolicy`.
   `device.open` and its digest already use the effective hidden list; `offline.settingsGet`
   returns raw stored filters only to holders of `customize`, who already see the configuration's
   field ids, and filters carry no record values.

SHOULD findings:

- **S1:** add cases where the hiding is indirect, so the role's own policy hides nothing on the
  deal (a deal computed field reading a type `limited` may not read, through a reference or a
  rollup; or a number pattern dated by a hidden date), and a member holding `limited` plus a role
  that sees `amount`, to pin that their filter is refused.
- **S2 (older than the patch):** `hiddenFromSomeReader` builds role policies from a freshly loaded
  configuration while the roles and schema come from the request; a publish in between could mix
  versions (a filter wrongly refused, or stored and later refused on a device; nothing leaks).
  Take the roles from the same loaded configuration.

VERDICT: approve

## What was done with the findings

- S1 applied: `packages/server/test/offline/computed-filters.test.ts` gained a `job` field of the
  deal over an indexed reference to the company (`limited` may not read companies; refused only
  through `effectivePolicy`, and the case fails without the fix) and the member holding `limited`
  and `sales` (lists by the amount, the working set is still refused). The deal has no date field
  hidden from `limited`, so the number-pattern variant is covered by the reference case instead.
- S2 applied: roles, policies and schema all come from the one stack `hiddenFromSomeReader`
  loads, and the filter is checked against that schema's type.
- Both recorded in `docs/DECISIONS.md` ("T07D merge of main (18 December 2026)").
