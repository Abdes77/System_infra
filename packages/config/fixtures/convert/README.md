# Conversion fixtures

One customized tenant per file, for the move between storage 1 (whole documents) and storage 2
(rows per object): online step 0400 (T04S07) and the conversion rehearsal of
docs/design/part-04.md 9 (T04S17).

```
{
  "about": "what the tenant shows",
  "on": ["crm-template-v1.json"],            // template fixtures of ../v1 its pins name
  "versions": [{ "pins", "source", "doc" }],  // version 1, 2, ... in order; the last is published
  "draft": { "baseVersion", "pins", "rev", "doc" }   // optional: an open draft
}
```

Every version and the draft are valid on their pins (`stackIssues` finds nothing).
