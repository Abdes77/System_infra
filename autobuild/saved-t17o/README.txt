Saved 2026-12-30 19:13 UTC
closing line 5448e51f4920e56172671be5ba5de6899dfe0e1b T17OS04: reports and the review of its line
prepared line a18dd7360633bc78094dfc91c0f2c9b627063aac T17OS17: The whole flow through the API, rule 10, and hardening (closing line)

The closed steps T17OS02, T17OS03 and later live in a local clone only (see autobuild/HANDOVER_T17O.md). To bring them back:
  git fetch origin main claude/final-build-t17o claude/final-build-t15i-f-a
  git fetch autobuild/saved-t17o/closing-line.bundle 't17o-*:refs/heads/t17o-*'
Then clone the repository to /home/user/t17o-gate, make branch claude/final-build-t17o there from t17o-closing-line, put state.json
to autobuild/state.json and guard.json to autobuild/logs/guard.json, fetch main into refs/remotes/origin/main.
prepared-uncommitted.patch belongs on t17o-prepared (git apply). Never push the clone by hand.
