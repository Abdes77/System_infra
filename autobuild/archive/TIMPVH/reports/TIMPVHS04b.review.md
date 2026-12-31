# TIMPVHS04b, review

One small problem found and corrected (a comment). No behaviour changed. No frozen contract file changed.

## Problems

1. **Low: the rule for `build` at `platformSecrets` was incomplete** (`packages/server/src/connectors/registry.ts`). It says what `build` must not do "for that to be enough": join two texts, put one after a brace of its own, decode one. Two more ways get past `namesGateValue`: taking characters out of the middle of a text (`{ {sec ret:appKey}}` without its spaces) and normalizing it (full-width braces, NFKC). No connector does either today. Changed: one clause in the comment. No test, for there is no behaviour to test.

## Left as it is

- **Percent-encoding in small letters** (`%2f`) is no form that `cleanOf` or the gate cleans from an answer. A platform value that an encoder would change could come back that way. This holds for every secret today, and `cleanOf` and `packages/egress` are closed in this step. It matters only if an app key has such characters: S07 or the ServiceTitan step should look at the real key's shape.
- **The idempotency key** also goes into a header, where the gate fills placeholders, and is not asked. Every caller in `packages/server/src` builds it from our own ids (step run, job, `newId()`), so no tenant can write it.
- **The second look after a refresh** (`prepare`, run again) has no test. The builder's reason holds: the box is sealed for the settings too, so a row changed in between is refused earlier.

## What was checked

- **By reading:** the whole diff except files under `autobuild/`; `call.ts` whole; the gate's `request.ts` and `replace.ts`; the other callers of `callConnector` and of `openSecrets`.
- **Ways to make the value appear:**
  - A setting, an input, a member's name, a text cut in two: refused before the refresh and before `build`. Every cut of `{{secret:<name>}}` leaves `{{` or `{secret:` in one half.
  - A tenant's own secret or a derived value that holds a placeholder: the gate fills in one pass, so it goes out as text.
  - A redirect: the gate escapes braces in a location; the record is cleaned, also when the request used no value.
  - An error, a detail, a raw body, `body.read`, a token answer (scope and `error`): cleaned.
- **The new scope search:** compared with a regular expression written separately, on 600,000 random pairs of a text and a value, each as a part and as the whole: no difference. The slowest input tried, a scope of 4,096 characters, took 92 ms for one value.
- **Protected files:** none changed. In `account.test.ts` only one comment line and one import line were replaced; the rest is added.
- **Definitions, `DECISIONS.md` lines and the copied-files rule:** as the brief asks; nothing was copied.

## Runs

- Before the comment change: all of `packages/server/test/connectors`, `packages/server-admin/test/connector-types`, and `isolation/account-hosts`, `isolation/oauth`, `isolation/connectors`, `procedures/connections`: 30 files, 949 tests passed.
- After it: `account`, `account-oauth`, `leak`, `oauth-golden` and both `account-hosts` files: 6 files, 312 tests passed.
- After it: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and the type check of the new tests: exit 0 each.
- No full `pnpm verify`, as the brief says for the reviewer. `registry.ts` is now newer than the builder's full run, by this comment only.
