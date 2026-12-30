Saved 2026-12-30 17:24 UTC
closing line 20d45393b04bd70cebbe14ea8152512656281643 T17OS06b: review
prepared line 489fe09a51bea02f1e39aa14d02c09202bfb7f7d T17OS03: the system writes of an order line are tested as reviewed, a stale removal is told of its version

The closed steps T17OS02, T17OS03 and later live in a local clone only (see autobuild/HANDOVER_T17O.md). To bring them back:
  git fetch origin main claude/final-build-t17o claude/final-build-t15i-f-a
  git fetch autobuild/saved-t17o/closing-line.bundle 't17o-*:refs/heads/t17o-*'
Then clone the repository to /home/user/t17o-gate, make branch claude/final-build-t17o there from t17o-closing-line, put state.json
to autobuild/state.json and guard.json to autobuild/logs/guard.json, fetch main into refs/remotes/origin/main.
prepared-uncommitted.patch belongs on t17o-prepared (git apply). Never push the clone by hand.
