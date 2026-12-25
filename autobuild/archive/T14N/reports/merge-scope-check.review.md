# Review: shared scope check `namedBy` (commit 378740928)

No changes needed. By reading only; no test was run.

## `money.numbering.setNext` is unchanged
- Every branch of the old `checkedScope` maps one to one, in the same order: no pattern takes only `''`; no `|`, a wrong period, an empty second part of an entity pattern, a non-id and a `per` that is neither entity nor reference are refused; a choice option is taken before the id test.
- A reference without a target type was refused through `among(undefined)`, now through null. Same `invalid_scope`, still no query.
- Order kept: field NOT_FOUND, `next` out_of_range, `scope` invalid_scope, entity check in the change, not_higher.
- `checkEntity` is untouched: a fiscal scope takes `for key share`, others a plain read. Archived entities are still accepted.
- Hidden fields: `visibleFields` only got a narrower parameter type. `ctx.policy` is the effective policy, which hides a number dated by or counted per a hidden field.

## The audit side fails closed
| Object after `<field id>\|` | Values shown |
|---|---|
| none (`''`) | only for a visible field without a pattern |
| period only | only if the period form fits and the pattern needs no entity |
| entity | only if it is an entity of this tenant (archived too, as in the list) and a fiscal year is in range |
| reference record | only if the reader's own store returns it; deleted, unreadable, or unknown type: no |
| choice option | only a present option of the field |
| user, org unit | never (the schema refuses such a `per`; `namedBy` gives null) |
| malformed or upper-case ids, extra `\|`, no `\|` | never; an upper-case field id is not found, and raises store it in lower case |

Without `customize`, and for a hidden, unknown or no longer numbered field: `{}`. `audit.list` and the export share this code.

## Tenants and queries
- No crossing: entities come from `listEntities(ctx.db)` with `tenant_id`, records from the caller's store, fields from the tenant's own schema.
- No query per row: per page at most one entity read, plus one `getMany` per record type and 200 ids. Nothing is read when the page has no such row.

## Note, no fix needed
- The audit side does not check the feature `money.numbering`; with it off, a `customize` holder who sees the counter still reads its past values. History of data they may see, not a leak.

The change may ship.
