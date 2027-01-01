p='autobuild/steps/TIMPCS07a.md'; s=open(p).read(); a="- **`without builder:`** a person"
assert s.count(a)==1
new="""  Since TIMPCS06a's review there is a third reason, `records_kept`: every load that stands was undone but its undo kept records (`counts.undo.kept` with a reason other than `gone`). The client stops and says so too; one case.
  The run rows are written as TIMPS and TIMPS2 write them: an ended load has `counts.objects` for every table and `batch_import_id` null; `undone_by_run_id` names the undo that is `done`.
"""
open(p,'w').write(s.replace(a,new+a))
