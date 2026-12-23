# Review of TADCS02a · Attack cases first

Changes were needed. 356 cases were read one by one against the spec, the defaults, section 5 and the briefs of the steps that
run them; 13 were corrected and 14 added: 370 now.

Changed case ids: changed: twice-28, twice-29, wrong-place-5, same-person-19, same-person-27, same-person-29, same-person-31, same-person-59, same-person-60, same-person-61, same-person-65, same-person-86, erasure-1; added: consent-40, consent-41, twice-93, twice-94, twice-95, twice-96, twice-97, twice-98, twice-99, twice-100, wrong-place-20, same-person-93, same-person-94, erasure-28; removed: none; no id and no step of an existing case changed.

## Problems found

1. **Cases whose step could not run them** (medium: the builder would have had to move them or prove less than they say).
   - twice-28, twice-29 (TADCS10b) wanted the row claimed and sent by the send job, which come with TADCS12a and 12b. They now
     send one request through `callWire`, as TADCS10b can. The whole way is new: twice-97 (Google, a result in doubt) and
     twice-98 (LinkedIn), both TADCS12b.
   - same-person-19 (TADCS09c) ran the scan of TADCS09d: now the people table is brought up to date.
   - same-person-29, -31, -86 (TADCS12a) ran the send job of TADCS12b: now `lookAtBatch`, `ensureTie`, the look and the claim.
   - same-person-27 (TADCS12b) asked that no correction leaves, which could not fail before TADCS13b makes corrections. It keeps
     its side of the send; the correction is new as same-person-94 (TADCS13b).
2. **Input that did not fit together** (low).
   - same-person-61: kind `won` with the name of a target for both kinds; the kind is now `both`.
   - same-person-59, -60, -61, -65: code 1893, which none of the wires' error tables I looked at has. Now the code of the platform
     of the case: 5317 (Microsoft), 6200 (Meta), DUPLICATE_NAME (Google). The class, by which the rule decides, is unchanged.
   - erasure-1: `billing` on a row that was never claimed; now `account`.
   - wrong-place-5: did not say that the new account row holds the targets, without which the claim must wait.
3. **Attacks that were missing** (medium), each with its rule:
   - consent-40, -41 (TADCS04): `denied` with nobody named; the chosen origin's country protected but not in the list of all (1710)
   - twice-93 (12a): the platform switched off while a row is ready (1713, 1716)
   - twice-94 (12b): the amount changes between two tries: the second has the first value (1712, 1717)
   - twice-95 (12a): a sale lost while its row is in doubt: `unsure`, never `skipped` (1713)
   - twice-96 (12a): `waiting` for a sign-in for three days with the first send in question, at Meta (1716, 1717)
   - twice-99 (12a): a lead changed between claim and request, never sent and in doubt (1713, step 3)
   - twice-100 (13b): another amount 31 days after it was sent (1718)
   - wrong-place-20 (12b): the payload of a send job names an account and a target of tenant B (1714.5)
   - same-person-93 (12a): the sale is given another person, who had said no (1710, 1713)
   - erasure-28 (13b): a lead deleted while a correction is due (1719). erasure-10 says "no correction" too, but at TADCS13a that
     cannot fail yet.

## Checked and left as it is

- Every case of a free step, member by member: the test compares the names, I read the values. Bounds of age, of the 40 hours, of
  the 13 days and of the 25 months were worked out by hand, the two `fbclid` instants by computer.
- The names the brief asks for, the eight points and the defaults: each has its case; default 19 is left out with a good reason.
- The four readings of the builder's report: they follow the text or ask only for what is certain.
- `cases.ts` and its test: nothing weak found, not changed. `.env.example` holds the variable. No secret, no product code, no
  copied file, so no row in `THIRD_PARTY.md`. No frozen contract file was changed.

## To know

- The order the brief asks for was not kept strictly: I had read the builder's list of titles before I wrote my own attacks, and
  compared them with the cases afterwards. The expected ends were checked by reading, not against code: there is none yet.
- No case has `transient` with `not_applied` (default 31: "no wire today"); TADCS05a's own generated table asks for it.
- The builder's report still names 356 cases, and its counts per step and lists per point are without the 14 new ones. The line for
  `docs/DECISIONS.md` should say 370 instead of 356.
- Cases per step now: 04 57, 05a 41, 06 16, 09a 18, 09b 24, 09c 10, 09d 22, 10a 28, 10b 16, 11 13, 12a 34, 12b 29, 12c 11, 13a 30, 13b 13,
  14a 3, 14b 5.

## Run after the changes

`tadc-checks.mjs free`, `tests …/attacks/cases.test.ts` (11 passed), `attacks --complete`, `scope TADCS02a`: ok.
`tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. The full `pnpm verify` was not run (section 1).

Changed after the full run: packages/server/test/advertising/results/attacks/consent.json, packages/server/test/advertising/results/attacks/twice.json, packages/server/test/advertising/results/attacks/wrong-place.json, packages/server/test/advertising/results/attacks/same-person.json, packages/server/test/advertising/results/attacks/erasure.json (no full run had been made when I changed them)
