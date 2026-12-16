# Brief for applying the second review to the track specs, part 39

Four independent critics reviewed the 17 specs. Their reports and the rulings are in
`autobuild/specs/part-39/SPEC_REVIEW.md`. Read that file in full: the four reports, then the
section "Rulings", which wins over a report wherever it refines one.

Apply to YOUR specs (named in your task) every finding that names one of them, as ruled:

- Use the critic's exact change where it gives one; where the ruling refines it, follow the
  ruling. Where a finding names two specs, change your side so that it matches the names and
  signatures written in the finding and the rulings, word for word: the writer of the other
  spec applies the other side at the same time and cannot see your edit.
- Change the requirement, and also everything in the same spec that repeats it: the opening
  paragraph and the needs, "Where the track starts", the KPI table, "Decisions taken by
  default", the files a step produces, the step outline and its "Order" paragraph. Add a step
  only where a finding needs one; renumber nothing that another spec refers to unless the
  finding says so (if a step is added, give it the next free number and place it in the
  "Order" paragraph).
- Remove every "adds it if absent", "if merged", "whichever merges first" that the rulings
  settle; after this pass each thing has one owner.
- Do not undo anything the review did not ask to change. Do not edit the design, another
  writer's spec, or any other file. No commit, no push, no test run.
- If a finding is wrong for the code (open the code and check before you say so), do not apply
  it: report it with the evidence.

Return, in at most 12 lines: per spec, the findings applied (by critic and number) and the
final number of steps; any finding not applied and why; any name you had to choose that the
rulings did not fix.
