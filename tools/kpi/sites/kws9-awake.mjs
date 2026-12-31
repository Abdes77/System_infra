// KWS9 (./kws9.mjs), part (e): keeps one core busy with nothing, behind everybody else, for as long
// as the process that started it lives. Started by ./kws9-load.ts for each core, in a session of
// its own, with an IPC channel: `chrt --idle 0 nice -n 19 taskset -c <core> node <this file>`.
//
// A core that sleeps takes its time to wake: here a statement takes 0.5 ms on a quiet machine and
// 0.15 ms on a busy one. So the load itself, which keeps the cores awake, made the sign-in faster,
// and hid what it cost. With this the cores are awake in both states. Whoever has work goes first:
// the scheduler gives an idle task only what nobody wants, `/proc/self/autogroup` says the same of
// its session where sessions share, and `nice` keeps its time apart in `/proc/stat`.
import { writeFileSync } from 'node:fs';

process.once('disconnect', () => process.exit(0));
try {
  writeFileSync('/proc/self/autogroup', '19');
} catch {
  // The kernel does not group by session.
}
const spin = () => {
  const until = performance.now() + 20;
  while (performance.now() < until);
  setImmediate(spin);
};
spin();
