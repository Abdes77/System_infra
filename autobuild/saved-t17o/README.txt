Saved 2026-12-30 22:00 UTC
closing line 33c5a90c27cfb6a76c945a6f220fc46025c9fbf4 T17OS04: review
prepared line 006a0d490317f786d55958f998d0b6d3c49a9292 T17OS17: The whole flow through the API, rule 10, and hardening (closing line)

The closed steps T17OS02, T17OS03 and later live in a local clone only (see autobuild/HANDOVER_T17O.md). To bring them back:
  git fetch origin main claude/final-build-t17o claude/final-build-t15i-f-a
  git fetch autobuild/saved-t17o/closing-line.bundle 't17o-*:refs/heads/t17o-*'
Then clone the repository to /home/user/t17o-gate, make branch claude/final-build-t17o there from t17o-closing-line, put state.json
to autobuild/state.json and guard.json to autobuild/logs/guard.json, fetch main into refs/remotes/origin/main.
prepared-uncommitted.patch belongs on t17o-prepared (git apply). Never push the clone by hand.
