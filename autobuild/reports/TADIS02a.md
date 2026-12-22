STATUS: DONE

252 attack cases in `packages/server/test/advertising/leads/attacks/`, with their reader and its test. No product code.

| File | Cases | | File | Cases |
| --- | --- | --- | --- | --- |
| `moves.json` | 35 | | `answers.json` | 28 |
| `page-proof.json` | 48 | | `landing.json` | 11 |
| `page-time.json` (group `page-proof`) | 56 | | `foreign-ids.json` | 17 |
| `bells.json` | 22 | | `leaks.json` | 14 |
| | | | `role.json` | 21 |

## Done when

- `cases.test.ts` (ids unique and well formed, each group there, every member filled, unknown id throws, every row of
  `page-time.json` has a verdict of the closed list): `pnpm test packages/server/test/advertising/leads/attacks/cases.test.ts`
  -> `Test Files 1 passed (1)`, `Tests 7 passed (7)`.
- `node autobuild/steps/tadi-checks.mjs attacks --complete` -> `tadi-checks attacks: ok`.
- `node autobuild/steps/tadi-checks.mjs free` -> `tadi-checks free: ok`.
- `node autobuild/steps/tadi-checks.mjs scope TADIS02a` -> `tadi-checks scope: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> exit 0 each.
- No full `pnpm verify` was run, as the brief says.

The seven points of Q41.1662:

1. `moves-1` to `moves-35`; the managed Page and the connected account in `page-proof-16` to `page-proof-48`. The case asked for
   by name: pure `page-proof-1`, whole `page-proof-2`. Beside it (pure / whole): given up 3 / 4, 59 minutes 5 / 6, a list breaks
   off 7 / 8, found again 9 / 10. The five cases of Q41.1234: 16, 17, 18, 19, 20; the three opposite ones: 44, 45, 46.
2. `bells-1` to `bells-22`.
3. `answers-1` to `answers-7`.
4. `landing-1`, `landing-2`, `landing-6` to `landing-10`.
5. `foreign-ids-1` to `foreign-ids-5`, `foreign-ids-8`, `foreign-ids-9`.
6. `leaks-1` to `leaks-14`.
7. `role-8` to `role-13` (between the steps of Q41.1627), `role-1` to `role-7`.

The verdicts of `page-time.json` were written by hand from rules 2 to 6 of Q41.1615, each with its reason in `why`. A small
separate program, not kept in the repository, then judged the 56 rows by the same rules: no difference. It was written by the
same builder, so it finds slips and not a misreading of the rules.

Provides: from `attacks/cases.ts`
- `leadAttack(id: string): LeadAttack` (throws for an unknown id)
- `pageTimeAttack(attack: LeadAttack): PageTimeAttack` (the row of `page-time.json`; throws for another case). TADIS10a:
  `const c = pageTimeAttack(leadAttack('<id>')); expect(judgePageLead(c)).toEqual(c.verdict)`
- `readAttacks(folders?: readonly string[]): Map<string, LeadAttack>` (without an argument `attacks/` and, when it exists,
  `attacks-added/`; an id that stands twice throws)
- types `LeadAttack { id, group, title, given, attempt, expect, step }` (the three in the middle are lists of sentences),
  `PageTimeAttack`, `PageTimeVerdict`, `AttackProof`

Rule 14: nothing generic is implemented, so no package was searched for; used are `node:fs` and Vitest of the repository.

Left out: two questions the texts do not settle, so that no frozen case decides them by accident
- A lead of our **own** form whose `reading` was set to false, outside the signed time. Q41.1622, 3 says it is not stored; the
  order in the brief of TADIS10a names `form_not_read` only inside the signed time. Such a form is not asked for, so it should
  not come up. TADIS10a decides.
- An own form's lead from the time a tenant was away, when it returns to a Page by itself with nobody in between: Q41.1604 keeps
  `held_since`, the brief of TADIS09a lets a new naming begin a new hold. `moves-26` tests only what both texts agree on.

Deviations:
- No file outside "Owns" was changed.
- `page-proof-153`: with a signed proof and a later one of staff on one Page, a lead after the signed `until` is held back. The
  brief of TADIS10a says "after every `until`"; read literally it would drop the lead for good. Reason in `docs/DECISIONS.md`.
- Beyond the listed "Read", the "Interfaces" of the briefs of the steps that run the cases were read, because a wrong `step` or
  `expect` would block them later.
- Size: about 5,000 lines, of which `cases.ts` has 87 and its test 133; the rest is data, one sentence per line. 66 cases belong to
  TADIS10a, 56 of them rows of the table; the gate wants a literal `leadAttack('<id>')` for each row.

Skipped: none; this step has no live check.
