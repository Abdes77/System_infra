# Review of TUI02S11a: "Check access", and "Who can see this record?"

Verify: GitHub

Verdict: good after the repairs below. Most of them concern what stood in the result table: several answers, or the roles beside them, were not true. Nothing was found that lets anyone see or do more than permitted.

Every repair but 5 (words only) has a case that fails on the code as built (ten red cases there, 64 of 64 green now), in `apps/client/test/access-explain-page.test.tsx` or `access-viewers.test.tsx`.

## Part TUI02S11: the page for a person

### Found and repaired

1. **High: "Create" beside a record** (`views/access/words.ts`). `holds` of `create` asks the store whether the person may read this record and its rule holds on it. So the page said "Create: No" of somebody who may create but not read that record, and "through several roles together" where one role gives it. The stored picture `check-access-record` showed that second case. "Create" is now answered for the type, also beside a record; its links are not marked. Cases: `beside a record says of "Create" …`, and two cells in `e2e/access-explain.spec.ts`, against the real server.
2. **High: about a type, "Yes" for what reading does not reach** (`words.ts`, `ActionTable.tsx`). The server's `allow` of `update` and `delete` does not ask for `read`, but the store does. The table said "Update: Yes" beside "This person sees no record of this type", and a plain "Yes" beside "Read: Yes, for some records". An answer about a type now says no more than the one for reading, and a sentence under the table says why. A role's card still says the role's own rule. Cases: `about a type promises no more than reading …` (4).
3. **Medium: the roles beside an answer about a type** (`ActionTable.tsx`). A "Yes" that takes two roles (one reads, one has the named action) had "No role" beside it. A role that gives only some records stood beside a plain "Yes" as if it gave that too. Case: `about a type names beside "Yes" …`.
4. **Medium: `null` said as "no"** (`ActionTable.tsx`). Under "Yes", a role whose own `holds` is `null` was counted as not giving it ("through several roles together"). It now reads "which role gives it depends on something you cannot see". Under "Depends …" a screen reader heard "No role"; it now hears the answer. Cases: `does not say that no role gives it alone …`; the existing `allow %s and holds %s` cases expected "No role" under "Depends" and now expect the answer.
5. **Medium: the words of a link** (`en.json`, `linkYes`, `linkNo`). `false` means that the record is not allowed through the link. That is also so when the link is there but the company cannot be read, or the role's condition does not hold. The page said "this record is not linked this way". It now says "allows it for this record" and "does not allow it for this record".
6. **Low: an answer about nobody** (`screens/settings.access-explain.tsx`). When `members.list` failed, the answer stood under "Choose a person" without a word. The error now stands above it with "Try again". Case: `says that the people could not be loaded …`.

### Checked, nothing found

- `allow` false with each `condition`; `other` with and without lines; `field: null`, `values: null`; hidden fields and refusals, also those of the roles together only. A hidden thing is said as "you cannot see", never left out.
- `NOT_FOUND`: one sentence for person, type and record. Without the grant or the feature: "Page not found" and no call, in the loader and on the page.
- No id in any text, label or title. The link on the members page stands under the feature, on a page that asks for the grant.
- Texts from the catalog, logical directions. Query keys hold person, type and record; signing out empties the cache.

## Part TUI02S12a: the list of people

### Found and repaired

7. **Medium: "Reads every record." of a role that reads nothing any more** (`views/access/Viewers.tsx`). The rule is asked after the list. With a publish between the two, `allow` is false and `condition` `none`, which was read as "every record". It now says that the rule could not be loaded. Case: `does not say "every record" …`.
8. **Low: a note kept across sign-outs** (`Viewers.tsx`). The person last opened was kept in the module, so the next admin at the same device was led to the person the one before had opened. It is now in the app's query client, which signing out empties. Case: `is forgotten with everything else …`. It calls `queryClient.clear()`, as `signOut` does, not `signOut` itself.

### Checked, nothing found

- Cursor: "Load more" follows `nextCursor` alone; a refused cursor reads the list again once, a second refusal is an error. Somebody on two pages is shown once, with the newer answer.
- No total, no "and others". "Nobody but you" only on a whole list in which everybody else is a plain no.
- Focus returns to the person opened. `visible` `null` names no role. The record's hidden name reads "this record". `NOT_FOUND` and `FORBIDDEN` also while loading more.

## Changed tests

- `access-explain-page.test.tsx`: new cases, and the one expectation named under 4. `access-viewers.test.tsx`: two new cases. `e2e/access-explain.spec.ts`: one assertion more.
- The six pictures were taken again and looked at. `docs/DECISIONS.md`: two lines of this step corrected, two added.

## Run

- The two component files: 64 passed. `pnpm test:e2e e2e/access-explain.spec.ts`: 2 passed. `typecheck`, `lint`, `check`: each `verify: ok`.
- Not run: `bundle:report` (the code changed is all in the page's own chunk, with no new import from a package), the a11y scan and the other browser files.

## Review items:

- `packages/api-contract/src/contract/access.ts` (TUI02S17): the comments do not say that `holds` of `create` asks for reading the given record, nor that `allow` of `update` and `delete` does not ask for `read`. Findings 1 and 2 came from that.
- The list says "through several roles together" wherever `visible` is true and `roleIds` is empty, as the brief orders. `roleIds` holds roles only "as far as the caller may know", so one role may give it alone; `access.viewers` does not tell the two apart. Low; TUI02S17.
- The page keeps an answer for 30 s and the server keeps roles for 30 s, so a role just changed on the members page may show up to a minute late. Low; TUI02S12c.
- A refusal by the server while `me` still says yes draws "Page not found" under the page's title. Low, no data is shown; TUI02S12c.
- The words of variables say "my units" on a page about somebody else, as the brief orders (`roleVariables` of `packages/builder`). Low; TUI02S17.
- `never shows an empty "%s" as a yes` runs one answer twice: the server says `other` for both. The server's own tests have to tell them apart.
