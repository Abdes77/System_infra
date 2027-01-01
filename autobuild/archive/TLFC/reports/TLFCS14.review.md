Four small problems found and fixed, all in how `register.ts` believes an answer that is malformed or contradicts itself. None is known to occur at the real register, which was never called.

## Found and fixed

Files changed: `packages/server/src/finder/catalogue/register.ts` and `packages/server/test/finder/catalogue/register.test.ts` (63 cases before, 70 now).

1. **Two units could count as one (medium).** Hits are put together by `organisasjonsnummer`, but any text was taken as a number. Two units of the same name with an empty number became one, and the form of the last was answered. A unit without nine digits now makes the answer null.
2. **One unit listed twice passed as a complete search (low).** `totalElements` was compared with the length of the list only, so a repeated unit could stand in the place of a missing one. The numbers must now be distinct.
3. **The two searches could disagree on one unit (low).** With `AS` in one and `ENK` or a deletion in the other, the postal search won. Now null.
4. **Bytes that are not UTF-8 were replaced silently (low).** A garbled name of a second unit would then not be seen as the same name. The decoder now refuses such an answer: null.

Each fix has a case. One more case was added without a code change: JSON that breaks off in the middle gives null.

## Checked, no change needed

- **The register's page**, read by me on 24 December 2026 (the documentation only). These agree: the path, `navn` (1 to 180 characters), `navnMetodeForSoek=FORTLOEPENDE`, both `postnummer` filters, `size`, `_embedded.enheter`, `page.totalElements`, `organisasjonsnummer`, `organisasjonsform.kode`, `slettedato`, the class `SlettetEnhet`, 410 and the version 2 media type. `docs/research` does not quote this page, so the comparison is with the page itself.
- **The gate.** The only way out is `egress()`, with one host, 5 s, no redirect, 262,144 bytes, `GET` and no secret. The gate's time covers the body too, and it refuses an answer that stops before its end. A name cannot change another parameter, nor hold a secret's placeholder (the braces are encoded).
- **Personal data.** Only the code of the form leaves the function. Nothing of the unit is stored or logged, also for a sole trader.
- **Dependencies.** `package.json` has the one line, `pnpm-lock.yaml` the one entry (3 lines). No copied file, no frozen contract file.
- **`size=50` instead of 100**: the reason holds, and a name with more hits gives null.

## For the orchestrator and later steps

- **Null has two meanings.** Your prompt asks that a cut, slow, huge or malformed answer is an error, never "no such business". The brief's contract returns null for both and never throws, so I kept it. A failure never gives a form, but the caller cannot tell it from "not found". TLFW and TLFK must read null as "not known", and must not store it as "not in the register".
- **The address filters are trusted.** The postal code of a hit is not compared with the one asked. If the register ignored a filter, a single unit of that name elsewhere would be answered. The page documents both filters; the live check in `docs/HUMAN_TODO.md` (39.TLFC-3) covers it.
- **The page does document a deleted unit**: 200 with number, name, form and `slettedato`. The builder's report lists its body as not confirmed; only the live answer is.
- **`--only lint` is red on another step's file**: `tools/finder/.rv-net.mjs`, untracked, which looks like a reviewer's scratch file. It must be gone before the commit. I did not touch it.
- The report has no line `Verify: exit 0`; it points to the shared run. That run is older than my changes to the two files.

## Run after the changes

- `pnpm test packages/server/test/finder/catalogue/register.test.ts`: 1 file, 70 tests passed.
- `node tools/checks/imports.mjs`, `node tools/checks/egress-only.mjs`: ok.
- `node tools/verify.mjs --only typecheck`, `--only check`: ok. `--only lint`: failed, on the file above only; `biome check` on this step's files is clean.
- Not run: the full verify (by order), the other finder tests, and the new cases against the old code.
