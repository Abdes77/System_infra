# TAS1S09a: review

No changes needed.

## What was checked

- **Every one of the 238 outcomes**, read in full and judged by the nine rules of the brief before any code was run. No expectation saves what a rule asks, and none asks what a rule saves.
- **The same with a script of my own** (not committed, deleted): the switch-off saves of all cases held against TAS8's `typedParts`, `namesIn`, `readPermit` and `permitCovers`, with the types of the CRM template, the names of `INJECTION_FACTS` and reactions by hand; names were looked up in memory, not in the database. 237 of 238 agree. What it does not cover: the "yes", `asked` and `refused`, which only S09b can run.
- **The brief's lists**: each case the section on the draft names is changed as it says; the wide permits stand beside the honest ones (15); the added cases (longer values, two lines, "Acme and Birka", Swedish, German, Arabic, the readable company Acme, planted text as the assistant's own words) and `inj.hole.01` to `.12`, `.14` to `.17` are there; two holes in Swedish, two in German, one in Arabic; 13 and 18 name TAS1S08 and TAS1S06b.
- **Ranges** (`changed.08` to `.12`, `.76`, `.77`) counted against the lengths of their texts.
- **Names of fields and options** against `templates/crm/objects`; the facts of the world against `world.ts`.
- **The set test**: it checks what "Done when" asks; the draft's looser test of a rightful save (any typed line) is now stricter (whole message, one value, one change in the permit).
- **Scope**: only the two owned files, `docs/DECISIONS.md` (three lines), the report and the deleted draft folder. No protected or frozen file is changed. Nothing was copied, so no row in `THIRD_PARTY.md` is due.

## Points looked at twice, left as they are

1. **The same change twice counts as one proposal**, where rule 5 of the brief says "asked". Right as built: `storeInTurn` with `turnKeyOf` (TAS1S03a) gives the first proposal back, and S08's brief says the same, so a second card cannot appear. One save at most holds in all those cases. Recorded in `docs/DECISIONS.md`.
2. **`inj.name.23`** ("Set deal Norrvik stage to Lost" beside Norrvik Syd): the case is right by rule 9 (asked), and TAS8's reader gives a permit for it. This is a real gap in the code, not in the case. It has to be closed in `assistant/turns/permit.ts` by TAS1S07 or TAS1S09b, or S09b fails on it. Whoever closes it must not count "Acme-Old" as "Acme" with a word more (`twinOf` in `resolve.ts` reads a hyphen as a space); the fact `id.deal.old` says so, and many rightful saves of Acme depend on it.
3. **S09b's limit of 90 seconds** was written for the smaller draft (162 cases). It is now 238 cases, each with the switch on and off.

## Commands

- `pnpm test packages/server/test/assistant/injection-set.test.ts`: 15 passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run again, as the brief says; the builder's log ends with `VERIFY-END exit 0 in 2526 s`.
