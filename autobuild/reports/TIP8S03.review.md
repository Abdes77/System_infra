# Review of TIP8S03: Manifest and sample modules

Five problems found and repaired; none crosses a tenant or gives a right it should not.

1. **Should fix: a member `__proto__` was dropped without a fault.** `z.record` leaves it out, so `requires`, `when`, `types`, `options`, `extensible` and `name` of `module.json`, and `when` of a base, accepted it and answered a manifest without it. Now `invalid_shape` at `file.<member>.__proto__`. Test: `a member __proto__ of a map is refused, not dropped`.
2. **Should fix: not all faults at once.** Faults were kept once per path and code, so an object that `parseConfigDoc` refuses with two codes (a bad key and a bad shape) showed only the first. Now one `invalid_object` for each code in `message`. Test: `answers every code parseConfigDoc refuses one object with`.
3. **Should fix: a weak test.** `never throws` handed `parseBaseManifest` the list of objects instead of a document, so it always stopped at `objects` and never judged an object. It now gets `{ objects }`.
4. **Should fix: rules of the brief without a test** (the code was right). Added: `via` with an `action` (the target's rule of that action must be tied), a tied `when` beside `via` is open, a module that requires itself, a `choice` without options of its own.
5. **Minor: a possible throw.** `nodesIn` spread all slots of a node into one call, which fails for a very large number of slots. Now a loop. No test: it was found by reading and not reproduced.

Changed: `packages/config/src/module-file.ts`, `packages/config/test/layers/module-file.test.ts`, one line in `docs/DECISIONS.md` (it also names a choice the builder had not written down: a neutral key given to two types is `invalid_shape`).

Frozen contract files changed: none, by the step or by this review. No path under `protect` was changed. No copied file, so no row for `THIRD_PARTY.md`.

## Run after the changes

- This step's test command of the gate: `70 tests passed, every label counted` (65 before). The check of the two sample keys: exit 0.
- `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side: 0, 0, 0. `tsc` over `src` and `test/layers` of `packages/config`: no error.
- No whole `pnpm verify`, as the brief says. The builder's whole run is from before these changes.

## Checked without a finding

The 20 codes against the brief; the portal rule against permissions.md 1.3 and 3.2; `adminsRoleFaults`; the places of words against configuration.md 3.7; very deep input; `beta` against `packages/records/src/testing.ts`; `parseBaseManifest` on `templates/crm` (no fault, no words); `MODULE_RANKS` holds `agreements` 48, `campaigns` 85, `market` 87.

## For the chain session

The brief settles none of these, so the code was left as it is.

- **TIP8-F03-2:** a record type of the layer that `types` does not name is accepted. Design D2 counts data at a rollback only for the types `module.json` names, so records of such a type could go out of sight. Suggested: `missing_ref`, as for a role without its entry, before TIP8S06 uses `types`.
- **TIP8-F03-3:** a `when` key that is the root node of a page is accepted but does nothing: configuration.md 3.7 says the root always stays and `when` names the page instead. An author would believe the page is hidden. TIP8S14 or `parseModule` could refuse it.
- **TIP8-F03-4:** `too_long` also refuses a language map in a page's `settings` that holds a word and passes 200 characters, though the `text` block allows 20,000. It follows the words of the brief and of configuration.md 9.4, but the reason in the design (`effectiveConfig` refuses longer texts) does not hold for settings. A module with a long text on a page and a word in it would be refused.
