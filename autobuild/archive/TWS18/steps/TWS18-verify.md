# The full verify of a step (every build step of track TWS18)

`pnpm verify` takes 12 to 30 minutes here, longer than a shell call may last and at times longer than the gate's limit of 1,000 s. So you run it once, to its end, when
every file outside `autobuild/` and `docs/` is final:

```sh
mkdir -p .tmp; nohup setsid node autobuild/steps/tws18-checks.mjs verify <step id> > .tmp/tws18-<step id>.out 2>&1 &
timeout 580 bash -c 'until grep -q "^tws18-checks verify" .tmp/tws18-<step id>.out; do sleep 10; done'; cat .tmp/tws18-<step id>.out
```

Repeat the second line until it prints. The run writes `autobuild/reports/<step id>.verify.json`: exit code, seconds and a hash of the content it ran on. Copy its line `Verify: exit 0 in <n> s` into your report. The gate computes the hash again; any later
change outside `autobuild/` and `docs/` needs a new run. A red test outside your step that passes alone: name it in the report and run again; never loosen, skip or raise anything.

**For the reviewer** (in place of a verify of your own): when you change nothing outside `autobuild/` and `docs/`, run no full verify. When you do, run it again as above and put the new `Verify:` line in your review report.
