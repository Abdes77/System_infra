// Stands for native code taken over by a document: it starts a process of its own, which keeps the
// output of the reading process open after that is gone, and says its number.
import { spawn } from 'node:child_process';

const { pid } = spawn('/bin/sleep', ['60'], { stdio: 'inherit' });
process.stdout.write(`${pid}\n`);
setInterval(() => {}, 1_000);
