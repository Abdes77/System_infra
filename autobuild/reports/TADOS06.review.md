# TADOS06 · Review

One problem found and mended, in two lists of one file. No leak found.

## Changed

1. **Medium: documented codes came out as `other`** (`packages/server-admin/src/advertising/error-codes.ts`).
   - Meta: only the pairs in the wire's source were listed. The wire takes its table from "Error codes" in
     `docs/research/advertising-wire-meta.md`, which names more, and it passes them on as `<code>/<subcode>`. So an expired token
     (`190/463`), the account's rate limit (`80004/2446079`) and a blocked app (`200/5258001`) were all `other`. Now 27 further pairs
     are listed one by one in `META_DOCUMENTED_PAIRS`.
   - Google: the reasons its research document names and the wire passes on (`RATE_LIMIT_EXCEEDED`, `SERVICE_DISABLED`,
     `ACCESS_TOKEN_SCOPE_INSUFFICIENT` and 14 of Data Manager) were `other` too. Now listed.
   - Both stay closed lists: another subcode or reason still gives `other`. Two tests added to `error-codes.test.ts`, each with
     refused cases. A line at the end of `docs/DECISIONS.md`.
   - This replaces the sentence of the builder's report that `190/463` is `other`.

## Attempts to get a person's data through `indexErrorCode`

- LinkedIn: only listed words, `10007` and a status `4xx` or `5xx` pass. Names, phone numbers, ids, spaces and line ends give `other`.
- Meta: only listed numbers and pairs. A listed seven-digit code such as `1504018` passes alone, because the wire can write it; a local
  phone number that equals one of these few would pass too.
- Microsoft and TikTok: numbers of at most five digits (Microsoft also `611274`), and Microsoft's listed names.
- Google: `quotaError.JOHN_SMITH` and `johnError.SMITH` pass. That is the form Q41.1910 sets, and both halves are member names and enum
  values of Google's answer, never text a person wrote. Left as it is.

## Checked, no change needed

- Literals: a search of my own over the snake-case words in the five wires' sources found no error code that the list lacks; what it
  listed are field names and similar words.
- LinkedIn's list against its research document: every word of the list stands there; the capital words it leaves out are statuses, roles
  and other values, not error codes.
- `versions.ts`: the earlier end wins, staff's end counts only for the version in the code, whole UTC days. The spy test wraps every
  wire and sees only the two constants read. `checkedAt` is returned whatever version it was entered for: Q41.1931 allows it, and
  it is recorded.
- Dependency lines: only the five packages, `workspace:*`. In `apps/` only `apps/admin` depends on `@erp/server-admin`.
- The wires, the protected paths and the frozen contract files are unchanged. No file was copied from elsewhere.

## Commands

- The step's two test files: 26 passed (26). `typecheck`, `lint`, `check`: ok. `pnpm check:licences`: `licences ok: 902 packages`.
  `tado-checks.mjs scope` and `verified TADOS06`: exit 0.
- Full run again, because product code changed (`tado-checks.mjs save TADOS06`); no code changed after it:
  Verify: exit 0 in 2684 s (2496 test files, 108117 tests)
