// Runs in a process of its own (safe.test.ts): prints what is read, resolved and compiled for the
// pictures while safe.ts is imported, by the first three calls at once, and by one more.
import fs from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';

const steps: string[][] = [[]];
const note = (what: string) => steps.at(-1)?.push(what);

function watch(holder: object, names: string[]): void {
  const functions = holder as Record<string, (...given: unknown[]) => unknown>;
  for (const name of names) {
    const real = functions[name] as (...given: unknown[]) => unknown;
    functions[name] = function (this: unknown, ...given) {
      const what = holder === WebAssembly ? 'code' : String(given[0]);
      // Node reads the modules themselves through the same functions.
      if (!/\.[jt]s$/.test(what)) note(`${name} ${what.replace(/.*\//, '')}`);
      return Reflect.apply(real, this, given);
    };
  }
}
watch(fs, ['readFileSync', 'openSync', 'existsSync', 'statSync', 'readFile', 'open']);
watch(fs.promises, ['readFile', 'open', 'stat', 'access']);
watch(WebAssembly, ['compile', 'instantiate']);
syncBuiltinESMExports();
registerHooks({
  resolve(name, context, next) {
    if (name.endsWith('.wasm')) note('resolve');
    return next(name, context);
  },
});

const { safePicture } = await import('../../src/images/safe.ts');
const call = () => safePicture(Buffer.from('GIF89a'), { widths: [16] });
steps.push([]);
await Promise.all([call(), call(), call()]);
steps.push([]);
await call();
process.stdout.write(JSON.stringify(steps));
