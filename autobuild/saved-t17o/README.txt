Saved 2026-12-30 17:18 UTC
closing line 14f3795f02f9d079d8c682862b509ecf44be4904 T17OS06b: whole run at exit 0, shared with T17OS03
prepared line da2ac96394ab2627555917f8e650aab4af0644ee T17O closing line: merge of T15I at 5b5a65e84d (invoices; the same main ce3475a2dd in both)

The closed steps T17OS02, T17OS03 and later live in a local clone only (see autobuild/HANDOVER_T17O.md). To bring them back:
  git fetch origin main claude/final-build-t17o claude/final-build-t15i-f-a
  git fetch autobuild/saved-t17o/closing-line.bundle 't17o-*:refs/heads/t17o-*'
Then clone the repository to /home/user/t17o-gate, make branch claude/final-build-t17o there from t17o-closing-line, put state.json
to autobuild/state.json and guard.json to autobuild/logs/guard.json, fetch main into refs/remotes/origin/main.
prepared-uncommitted.patch belongs on t17o-prepared (git apply). Never push the clone by hand.
