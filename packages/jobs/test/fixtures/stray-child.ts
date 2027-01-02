// A process wired like a worker (`stopOnSignal`) without a database, for stray-output.test.ts: its
// worker runs nothing, its reporter never answers, and once its input is closed it throws an exception
// that nobody catches. At its end it says how many there were. Argument: what then goes on.
//   output   every line written to its closed error output fails, as Node's console lets it through now
//            and then (a race between the end of the write and the end of its own listener)
//   again    each uncaught exception is followed by another one, so that no timer gets its turn
import { writeSync } from 'node:fs';
import { configureJobs, stopOnSignal } from '../../src/index.ts';

const mode = process.argv[2];
let exceptions = 0;
process.on('uncaughtException', () => {
  exceptions += 1;
});
process.on('exit', () => writeSync(1, `exceptions ${exceptions}\n`));
configureJobs({ report: () => new Promise<void>(() => {}) });
stopOnSignal({ id: 'stray', stop: async () => {} });
if (mode === 'output') {
  console.error = () => {
    const error = Object.assign(new Error('write EPIPE'), { code: 'EPIPE', syscall: 'write' });
    process.nextTick(() => process.stderr.emit('error', error));
  };
} else {
  console.error = () => {};
  process.on('uncaughtException', () => {
    process.nextTick(() => {
      throw new Error('again');
    });
  });
}
process.stdin.on('end', () => {
  setTimeout(() => {
    throw new Error('the first');
  }, 0);
});
process.stdin.resume();
console.log('ready');
