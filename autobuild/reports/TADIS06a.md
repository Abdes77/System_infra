STATUS: DONE

# TADIS06a · Rules of the platforms, and the fields of a lead

Verify: exit 0 (joined run of 05a, 06a, 07a, 10a, 05b, 10b, 11a, 12a)

## Done when

- Every fixture of TADIS02b gives its `expect` exactly (21 Meta, 23 LinkedIn, `toEqual`): `pnpm test packages/server/test/advertising/leads` gave `Test Files 4 passed (4)`, `Tests 111 passed (111)`. That run holds the two commanded files `rules.test.ts` and `map-fields.test.ts` and the two tests of TADIS02a/02b.
- 2,000 generated leads (seed 20261222): every answer is in `left` as it stood or in a member, nothing throws. `map-fields.test.ts`, "2,000 generated leads"; passed in the run above.
- The table is compared row by row with Q41.1601, written down in `rules.test.ts`; passed in the run above.
- `node autobuild/steps/tadi-checks.mjs free`: `tadi-checks free: ok`
- `node autobuild/steps/tadi-checks.mjs attacks TADIS06a`: `tadi-checks attacks: ok` (answers-7 to answers-11 as `leadAttack('<id>')`)
- `node autobuild/steps/tadi-checks.mjs scope TADIS06a`: `tadi-checks scope: ok`
- `node tools/verify.mjs --only typecheck`: exit 0 (`verify: ok in 79.7 s`)
- `node tools/verify.mjs --only lint`: exit 0 (`verify: ok in 13.6 s`)
- `node tools/verify.mjs --only check`: exit 0 (`check ok: ...`, `verify: ok in 142.9 s`)
- Full verify: not run here (worktree below `/home/user/wt/`); the work is left uncommitted.

Rule 14: used the installed `libphonenumber-js` (MIT) for phone numbers and the existing `normalizeEmailKey` of `inbox/leads-resolve.ts` to check an address; no parser written, no package added, no file copied. The rest (the table, the words, the mapping) is product glue, so nothing else was searched.

Provides:
- `advertising/leads/rules.ts`: `interface LeadRule` (scope, readBy, keyWithAt, fromIs, overlapMinutes, keptDays, keptConfirmed, sameCursor, afterError, pollMinutes, bell, bellIdsEqual, pageToken, formsBy); `type LeadRulePlatform`; `LEAD_RULES: Readonly<Record<LeadRulePlatform, LeadRule>>`; `HOOKED: readonly LeadRulePlatform[]`; `leadRule(platform: string): LeadRule | null`; `submissionKey(platform: string, at: string): string` (epoch milliseconds as text where `keyWithAt`, else `''`; throws `lead_time_unreadable` for a time that cannot be read).
- `advertising/leads/map-fields.ts`: `mapLead(platform: string, fields: readonly MappedField[], options: MapLeadOptions): MappedLead`; `MappedField = { name, value }`; `MapLeadOptions = { country: string | null; unnamed: string }`; `MappedLead = { name, email, phone, postalCode, city, message, left }`.
- `advertising/leads/field-names.json`: the words of each member.

Deviations:
- `mapLead` takes `{ country, unnamed }` instead of `country`, as the brief says. `platform` is accepted and not used: the rules behind the fixtures make the fallback for unnamed questions the same for every platform.
- Choices where Q41.1626 is silent are four `TADIS06a` lines at the end of `docs/DECISIONS.md` (lone first or last name, blanks-only answers, the TikTok headers and empty table cells, the fallback).
- No changed file outside "Owns" but this report.

Skipped: none. The TikTok column headers are not confirmed against a file of TikTok (see `docs/DECISIONS.md`).
